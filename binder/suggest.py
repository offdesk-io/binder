"""The suggestion runner: picks the leads and clients worth a message and writes one draft for each into
`suggested_messages` (repo/suggestions.py). Nothing is sent.

    python -m binder.suggest [--force] [--cap N] [--stale-days N]

A systemd timer starts it every hour (deploy/binder-suggest.timer) and it works only inside its window, weekdays every
two hours from 08:00 to 18:00 in BINDER_TZ; `--force` skips the window. The API runs it for one record or for all
(api/suggestions.py).

Who is picked is plain SQL, and the AI is not touched until somebody is: a run with nothing to write never builds
the AI client, so costs nothing. Two things get a draft. (1) Every planned step of type message or email that is due
today or overdue, on a lead (the first stage too), an active or paused client, or a partner or referrer that is not
closed: each step gets one draft ever, even after it is sent or dismissed (`suggested_messages.step_id`), and a call, a
meeting or any other type gets none. (2) A lead in `contacted`, `in_conversation` or `proposal_sent` that nothing has
been logged with for `stale_days`, unless it has an open suggestion, or had one that nothing has changed since, or it
has a due message or email step still without a draft (that step gets its own). Only one run goes at a time, the timer's and the API's alike (`RunLock`). A run writes at most `cap`
drafts, the most overdue first, and stops at the first AI failure rather than repeat it. Each run is a row in
`suggest_runs` with its tokens."""

import argparse
import datetime
import fcntl
import logging
import os
import sys
import threading
import zoneinfo
from typing import Any, Callable, Dict, List, Optional

from . import ai as ai_module
from .config import ConfigError, load_settings
from .db import connect, now
from .errors import Conflict, Invalid, NotFound
from .repo import interactions, orgs, steps, suggestions
from .statuses import CHANNELS, SUGGEST_STATUSES, display_verb

log = logging.getLogger("binder.suggest")

BY = "binder-suggest"
CAP = 10  # records written for in one run
STALE_DAYS = 14  # no logged contact for this long counts as quiet
WINDOW_FIRST, WINDOW_LAST, WINDOW_EVERY = 8, 18, 2  # hours, local: 08:00 to 18:00, every two hours
STAGES = ("contacted", "in_conversation", "proposal_sent")  # a lead's stages worth a nudge for being quiet
STEP_TYPES = ("message", "email")  # the planned steps that get a draft
LOCK = threading.Lock()  # one run at a time in a process


class RunLock:
    """One run at a time on the server: `LOCK` for this process and a `flock` on a file beside the database for the
    timer's process. It can be taken on one thread and released on another (the API takes it in the request and the job
    gives it back), and `release()` is safe to call twice."""

    def __init__(self, db_path: str):
        self.path = db_path + ".suggest.lock"
        self._file: Any = None

    def acquire(self) -> bool:
        if not LOCK.acquire(blocking=False):
            return False
        try:
            f = open(self.path, "a")
            try:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                f.close()
                LOCK.release()
                return False
        except BaseException:
            LOCK.release()
            raise
        self._file = f
        return True

    def release(self) -> None:
        f, self._file = self._file, None
        if f is None:
            return
        try:
            f.close()  # closing drops the flock
        finally:
            LOCK.release()


class AIOff(Exception):
    """There is someone to write for and no AI to do it."""


def in_window(at: datetime.datetime, tz: str) -> bool:
    """True on a weekday, on the hour boundary the schedule names, in `tz`."""
    local = at.astimezone(zoneinfo.ZoneInfo(tz))
    return (local.weekday() < 5 and WINDOW_FIRST <= local.hour <= WINDOW_LAST
            and (local.hour - WINDOW_FIRST) % WINDOW_EVERY == 0)


def today(tz: str, at: Optional[datetime.datetime] = None) -> datetime.date:
    return (at or datetime.datetime.now(datetime.timezone.utc)).astimezone(zoneinfo.ZoneInfo(tz)).date()


_NUDGE_ROWS = (
    "SELECT o.id, o.next_step_due, "
    "coalesce((SELECT max(happened_at) FROM interactions i WHERE i.org_id = o.id), o.created_at) AS last_contact, "
    "(SELECT max(created_at) FROM suggested_messages s WHERE s.org_id = o.id) AS last_suggestion, "
    "max(o.updated_at, coalesce((SELECT max(updated_at) FROM interactions i WHERE i.org_id = o.id), '')) AS changed "
    "FROM organisations o WHERE o.kind = 'lead' AND o.status IN (%s) "
    "AND NOT EXISTS (SELECT 1 FROM suggested_messages s WHERE s.org_id = o.id AND s.state = 'open')"
    % ",".join("?" * len(STAGES)))


def _step_rows(conn, day: datetime.date, org_id: Optional[int] = None, cap: Optional[int] = None) -> List[Any]:
    """The steps due on `day` or before that have no draft yet and can have one, oldest due first. With `org_id`, that
    record's, whatever its status."""
    clauses, args = [], []  # type: List[str], List[Any]
    for kind, statuses in SUGGEST_STATUSES.items():
        clauses.append("(o.kind = ? AND o.status IN (%s))" % ",".join("?" * len(statuses)))
        args += [kind] + list(statuses)
    sql = ("SELECT s.id, s.org_id, s.due, s.type, s.channel, s.text FROM steps s JOIN organisations o ON o.id = s.org_id "
           "WHERE s.type IN (%s) AND s.due IS NOT NULL AND s.due <= ? "
           "AND NOT EXISTS (SELECT 1 FROM suggested_messages m WHERE m.step_id = s.id) "
           % ",".join("?" * len(STEP_TYPES)))
    params = list(STEP_TYPES) + [day.isoformat()]
    if org_id is not None:
        sql += "AND s.org_id = ? "
        params.append(org_id)
    else:
        sql += "AND (%s) " % " OR ".join(clauses)
        params += args
    sql += "ORDER BY s.due, s.id"
    if cap is not None:
        sql += " LIMIT %d" % cap
    return list(conn.execute(sql, params))


def _step_pick(r) -> Dict[str, Any]:
    what = r["type"]
    if r["channel"]:
        what = display_verb(r["type"], r["channel"])
        what = what.lower() if r["channel"] == "sms" else what  # the other words start with a name
    return {"org_id": r["org_id"], "step_id": r["id"], "why": "Its planned %s step was due on %s." % (what, r["due"])}


def pick(conn, day: datetime.date, cap: int = CAP, stale_days: int = STALE_DAYS) -> List[Dict[str, Any]]:
    """The drafts to write, at most `cap`: due steps first, the most overdue first, then quiet leads, the quietest
    first. Each is `{"org_id", "why"}`, `why` the sentence the AI is told, and a step's has its `step_id` too."""
    cutoff = (day - datetime.timedelta(days=stale_days)).isoformat()
    due = [_step_pick(r) for r in _step_rows(conn, day, cap=cap)]
    stepped = {r["org_id"] for r in _step_rows(conn, day)}  # leads with a due step still to write for, past the cap too
    quiet: List[Any] = []
    for r in conn.execute(_NUDGE_ROWS, STAGES):
        if r["last_suggestion"] and r["last_suggestion"] >= r["changed"]:
            continue  # suggested already, and nothing has changed since
        if r["id"] in stepped:
            continue  # its due step is the reason to write, and gets its own draft, not its silence
        if r["last_contact"][:10] <= cutoff:
            quiet.append((r["last_contact"], r["id"], "Nothing has been logged with them since %s." % r["last_contact"][:10]))
    return (due + [{"org_id": i, "why": why} for _, i, why in sorted(quiet)])[:cap]


def pick_one(conn, org_id: int, day: datetime.date) -> List[Dict[str, Any]]:
    """What somebody asked for on one record of any kind, unless it is closed (lost, parked, dropped or past), which is
    refused with Invalid. A draft for each of its message or email
    steps that is due and has none, up to the cap. With none of those, one draft for the record itself, refused with a
    Conflict while the record has an open suggestion, so a repeat asks nothing of the AI."""
    o = orgs.get(conn, org_id)
    if o["status"] not in SUGGEST_STATUSES[o["kind"]]:
        raise Invalid("This %s is %s, so no message is suggested for it. Reopen it first." % (o["kind"], o["status"].replace("_", " ")))
    steps_due = _step_rows(conn, day, org_id, CAP)
    if steps_due:
        return [_step_pick(r) for r in steps_due]
    open_ones = suggestions.list_for_org(conn, org_id)
    if open_ones:
        raise Conflict(open_ones[0], "This record already has a suggested message waiting. Dismiss it or mark it sent first.")
    return [{"org_id": org_id, "why": "The owner asked for a message for this record today (%s)." % day.isoformat()}]


def context(conn, org_id: int, why: str, day: datetime.date, step: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """What the AI is told about one record, and the step the message is for. Nothing about other records."""
    o = orgs.get(conn, org_id)
    people = [dict(r) for r in conn.execute(
        "SELECT id, name, role, preferred_channel, preferred_language, is_primary FROM contacts WHERE org_id = ? ORDER BY is_primary DESC, id",
        (org_id,))]
    for p in people:
        p["is_primary"] = bool(p["is_primary"])
    log_ = [{"type": i["type"], "channel": i["channel"], "on": i["happened_at"][:10], "summary": i["summary"][:600]}
            for i in interactions.list_for_org(conn, org_id, 5)]
    earlier = [{"text": r["text"], "state": r["state"]} for r in conn.execute(
        "SELECT text, state FROM suggested_messages WHERE org_id = ? ORDER BY id DESC LIMIT 3", (org_id,))]
    out = {
        "today": day.isoformat(), "why": why,
        "organisation": {k: o[k] for k in ("name", "kind", "status", "summary", "next_step", "next_step_due")},
        "contacts": people, "recent_log": log_, "already_suggested": earlier,
    }
    if step is not None:
        out["step"] = {"type": step["type"], "channel": step["channel"], "text": step["text"], "due": step["due"],
                       "contact_ids": step["contact_ids"]}
    return out


def _open_step(conn, step_id: int) -> Optional[Dict[str, Any]]:
    """The step, if it is still there and has no draft yet."""
    if conn.execute("SELECT 1 FROM suggested_messages WHERE step_id = ?", (step_id,)).fetchone():
        return None
    try:
        return steps.get(conn, step_id)
    except NotFound:
        return None


def run(conn, ai_factory: Callable[[], Any], picks: List[Dict[str, Any]], day: datetime.date, by: str = BY,
        org_id: Optional[int] = None) -> Dict[str, Any]:
    """Writes a draft for each pick and records the run. `ai_factory` is called only when `picks` is not empty, so a
    run with nobody to write for builds and calls nothing. Gives back `{"picked", "written", "error"}` and the run's
    tokens. Raises AIOff when there are picks and the factory gives None."""
    written, error = 0, None
    usage = ai_module.Usage("")
    if picks:
        ai = ai_factory()
        if ai is None:
            raise AIOff("AI is not set up on this server")
        for p in picks:
            used = None
            try:
                step = None
                if p.get("step_id") is not None:
                    step = _open_step(conn, p["step_id"])
                    if step is None:
                        continue  # ticked, deleted or already written for since it was picked: nothing to write
                try:
                    out, used = ai.suggest(context(conn, p["org_id"], p["why"], day, step))
                except ai_module.AIError as e:
                    used = e.usage
                    raise
                known = {r[0] for r in conn.execute("SELECT id FROM contacts WHERE org_id = ?", (p["org_id"],))}
                text = (out.get("message") or "").strip()
                if text:
                    who = out.get("contact_id") if out.get("contact_id") in known else None
                    if step is not None and step["contact_ids"] and who not in step["contact_ids"]:
                        who = step["contact_ids"][0]  # the step says who it is with, and the AI named someone else
                    channel = out.get("channel")
                    if step is not None and step["channel"]:
                        # The step says how. A suggestion can only hold a contact channel, so sms and slack store none.
                        channel = step["channel"] if step["channel"] in CHANNELS else None
                    suggestions.add(conn, p["org_id"], {
                        "text": text, "channel": channel, "reason": (out.get("reason") or "").strip() or None,
                        "contact_id": who, "step_id": p.get("step_id")}, by)
                    written += 1
            except Exception as e:
                # Whatever went wrong for this record, the run is still recorded with the tokens spent so far.
                log.exception("suggest: stopped on record %s", p["org_id"])
                error = str(e) if isinstance(e, (ai_module.AIError, NotFound, Invalid, Conflict)) and str(e) \
                    else "A draft could not be written; see the server log"
            if used is not None:
                usage.model = used.model or usage.model
                usage.input_tokens += used.input_tokens
                usage.output_tokens += used.output_tokens
            if error:
                break  # the same failure would repeat for every record, and cost
    if conn.in_transaction:
        conn.execute("ROLLBACK")
    conn.execute("BEGIN IMMEDIATE")
    try:
        conn.execute(
            "INSERT INTO suggest_runs(run_at, by_email, org_id, picked, written, model, input_tokens, output_tokens, error) "
            "VALUES (?,?,?,?,?,?,?,?,?)",
            (now(), by, org_id, len(picks), written, usage.model or None, usage.input_tokens, usage.output_tokens, error))
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    log.info("suggest: %d picked, %d written on %s: %d in, %d out%s", len(picks), written, usage.model or "no model",
             usage.input_tokens, usage.output_tokens, ", stopped: %s" % error if error else "")
    return {"picked": len(picks), "written": written, "error": error,
            "input_tokens": usage.input_tokens, "output_tokens": usage.output_tokens}


def main(argv: Optional[List[str]] = None, env: Optional[Dict[str, str]] = None,
         at: Optional[datetime.datetime] = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m binder.suggest", description=__doc__.splitlines()[0])
    parser.add_argument("--force", action="store_true", help="run outside the schedule's window")
    parser.add_argument("--cap", type=int, default=CAP)
    parser.add_argument("--stale-days", type=int, default=STALE_DAYS)
    args = parser.parse_args(argv)
    try:
        settings = load_settings(os.environ if env is None else env)
    except ConfigError as err:
        print(err, file=sys.stderr)
        return 2
    when = at or datetime.datetime.now(datetime.timezone.utc)
    if not args.force and not in_window(when, settings.tz):
        return 0
    lock = RunLock(settings.db_path)
    if not lock.acquire():
        log.info("suggest: skipped, another run is going")
        print("Skipped: another suggestion run is going", file=sys.stderr)
        return 0
    conn = None
    try:
        conn = connect(settings.db_path)
        day = today(settings.tz, when)
        run(conn, lambda: ai_module.from_settings(settings), pick(conn, day, args.cap, args.stale_days), day)
    except AIOff as e:
        print(e, file=sys.stderr)
        return 1
    finally:
        if conn is not None:
            conn.close()
        lock.release()
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    sys.exit(main())
