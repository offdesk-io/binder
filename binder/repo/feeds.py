"""Feeds across organisations: what needs attention, what happened lately, how
the numbers move over time, and what sits on which day of the calendar.

All stored timestamps are UTC with microseconds (db.now()), so cutoffs are
built in the same shape and compared as text. `next_step_due` is a plain date.
Activity is about the pipeline, so partners and referrers stay out of it as
organisations. Needs attention is for records left hanging: leads mid-pipeline,
and any client, partner or referrer whose next step is overdue (partners and
referrers are never quiet or stuck). A lead still in the first stage (the
backlog, never contacted) is never listed, and neither is a lead or partner that
is lost, parked or dropped. Needs attention also nudges key people we have not
logged with in a while. Trends and the calendar count every kind.
"""

import datetime
import itertools
import sqlite3
import zoneinfo
from typing import Any, Dict, List, Optional, Set

from ..errors import Invalid
from ..statuses import (INTERACTION_TYPES, INTRODUCER_KINDS, KINDS, LEAD_STATUSES, OPEN_LEAD_STATUSES,
                        PIPELINE_KINDS, statuses_for)
from . import orgs, people, row
from . import steps as step_rows

QUIET_DAYS = 14
STUCK_DAYS = 30
PERSON_QUIET_DAYS = 90  # a key person with no log for this long needs a word
NEVER_FORWARD = ("paused", "dropped", "lost", "parked")
# A next step on a record in the lead backlog, or set aside, is never called overdue.
NOT_CHASED = (LEAD_STATUSES[0], "lost", "parked", "dropped")
TRENDS_MAX_DAYS = 3660  # how far back trends reach
CALENDAR_MAX_DAYS = 366  # the longest stretch one calendar request covers
PIPELINE = "o.kind IN (%s)" % ",".join("'%s'" % k for k in PIPELINE_KINDS)


def _now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _today(tz: str) -> str:
    return _now_utc().astimezone(zoneinfo.ZoneInfo(tz)).date().isoformat()


def _cutoff(today: str, days: int) -> str:
    day = datetime.date.fromisoformat(today) - datetime.timedelta(days=days)
    return day.isoformat() + "T00:00:00.000000+00:00"


def attention(conn: sqlite3.Connection, today: Optional[str] = None,
              tz: str = "Europe/Lisbon") -> List[Dict[str, Any]]:
    """Organisations first, as {org, reasons}, most reasons first and then by
    name; then key people with no log for PERSON_QUIET_DAYS, A to Z, as
    {contact, reasons: ["quiet_connector"]}, where `contact` is a row of the
    people list. `today` (YYYY-MM-DD) is for tests; by default it is the date
    now in `tz`."""
    today = today or _today(tz)
    quiet_before = _cutoff(today, QUIET_DAYS)
    stuck_before = _cutoff(today, STUCK_DAYS)
    open_list = ",".join("'%s'" % s for s in OPEN_LEAD_STATUSES if s != LEAD_STATUSES[0])
    not_chased = ",".join("'%s'" % s for s in NOT_CHASED)
    rows = conn.execute(
        "SELECT o.id, "
        "  (o.next_step_due IS NOT NULL AND o.next_step_due < ? AND o.status NOT IN (%s)) AS overdue, "
        "  (o.kind = 'lead' AND o.status IN (%s) AND "
        "     coalesce((SELECT max(happened_at) FROM interactions i WHERE i.org_id = o.id), o.created_at) < ?) AS quiet, "
        "  (o.kind = 'lead' AND o.status IN (%s) AND "
        "     coalesce((SELECT max(at) FROM status_history h WHERE h.org_id = o.id), o.created_at) < ?) AS stuck "
        "FROM organisations o" % (not_chased, open_list, open_list),
        (today, quiet_before, stuck_before)).fetchall()
    out = []
    for r in rows:
        reasons = [k for k in ("overdue", "quiet", "stuck") if r[k]]
        if reasons:
            out.append({"org": orgs.get(conn, r["id"]), "reasons": reasons})
    out.sort(key=lambda x: (-len(x["reasons"]), x["org"]["name"].lower()))
    for p in people.quiet(conn, _cutoff(today, PERSON_QUIET_DAYS)):
        out.append({"contact": p, "reasons": ["quiet_connector"]})
    return out


def activity(conn: sqlite3.Connection, limit: int = 30) -> List[Dict[str, Any]]:
    """Newest first. An item is identified by (kind, id): an interaction and a
    status change can share an id. Interaction items carry `type`, `channel` and `summary`
    (their from_status/to_status are null); status items carry `from_status`
    and `to_status` (their type, channel and summary are null)."""
    rows = conn.execute(
        "SELECT * FROM ("
        " SELECT 'interaction' AS kind, i.id, i.org_id, o.name AS org_name, o.slug AS org_slug, i.happened_at AS at, "
        "        i.type, i.channel, i.summary, NULL AS from_status, NULL AS to_status, i.author_email AS by_email "
        " FROM interactions i JOIN organisations o ON o.id = i.org_id WHERE %s "
        " UNION ALL "
        " SELECT 'status', h.id, h.org_id, o.name, o.slug, h.at, NULL, NULL, NULL, h.from_status, h.to_status, h.by_email "
        " FROM status_history h JOIN organisations o ON o.id = h.org_id WHERE %s"
        ") ORDER BY at DESC, kind LIMIT ?" % (PIPELINE, PIPELINE), (limit,))
    return [row(r) for r in rows]


def _holding(status: str) -> Set[str]:
    """The kinds that have this status."""
    return {k for k in KINDS if status in statuses_for(k)}


def _record_moves(kind_now: str, rows: List[sqlite3.Row]) -> List[Dict[str, Any]]:
    """One record's forward moves, from its history oldest first. History does
    not record the kind, so the rows are read keeping the kinds the statuses
    allow so far. A change of kind, which is not a move, shows as a row those
    kinds cannot make, as a status "changing" to itself, or as the record ending
    up a kind the rows since the last change cannot lead to. A lead that was won
    is a client from then on."""
    out = []  # type: List[Dict[str, Any]]
    since_change = 0  # how many of `out` came after the last change of kind
    possible = _holding(rows[0]["from_status"] or rows[0]["to_status"])
    for r in rows:
        frm, to = r["from_status"], r["to_status"]
        if frm is None:
            possible = _holding(to)
            continue
        within = _holding(frm) & _holding(to)
        fits = within & possible
        if not fits and not possible & _holding(frm):
            fits = within  # a step is missing from the history: this record never showed the old status
        if frm == to or not fits:
            possible, since_change = _holding(to), 0
            continue
        possible = {"client"} if to == "won" else fits
        if "lead" in fits:
            kind = "lead"
        elif kind_now == "referrer" and "referrer" in fits:
            kind = "referrer"
        elif "partner" in fits:
            kind = "partner"  # a referrer never changes kind, so a record that is no longer one was a partner
        else:
            continue  # a client's move
        order = statuses_for(kind)
        if to not in NEVER_FORWARD and order.index(to) > order.index(frm):
            out.append({"kind": kind, "at": r["at"]})
            since_change += 1
    if since_change and kind_now not in possible:
        out.pop()  # the last of them was the change to the kind it is now
    return out


def _forward_moves(conn: sqlite3.Connection) -> List[Dict[str, Any]]:
    """Every status change that is a step forward, as {kind, at}, `kind` being
    lead, partner or referrer. Forward means the new status sits later in that
    kind's list than the old one, and is not one of NEVER_FORWARD."""
    rows = conn.execute(
        "SELECT h.org_id, h.from_status, h.to_status, h.at, o.kind FROM status_history h "
        "JOIN organisations o ON o.id = h.org_id ORDER BY h.org_id, h.at, h.id")
    out = []  # type: List[Dict[str, Any]]
    for _, group in itertools.groupby(rows, key=lambda r: r["org_id"]):
        history = list(group)
        out.extend(_record_moves(history[0]["kind"], history))
    return out


def trends(conn: sqlite3.Connection, since: Optional[str] = None, by: str = "day",
           today: Optional[str] = None, tz: str = "Europe/Lisbon") -> Dict[str, Any]:
    """Counts per day or per week (Monday first) from `since` (YYYY-MM-DD) to
    today, both in `tz`. Without `since` they start at the oldest status change
    or interaction. `buckets` holds the first day of each, oldest first, and
    every series has one number per bucket. The first week may start before
    `since`; nothing dated before `since` is counted, nor anything after today.

    `leads.won` counts the records that reached `won`, once per bucket each;
    `leads.forward` and `introducers` count forward moves (_forward_moves);
    `interactions` counts logged interactions by when they happened."""
    zone = zoneinfo.ZoneInfo(tz)
    end = datetime.date.fromisoformat(today or _today(tz))

    def local(at: str) -> datetime.date:
        return datetime.datetime.fromisoformat(at).astimezone(zone).date()

    if since is None:
        oldest = conn.execute("SELECT min(at) FROM (SELECT at FROM status_history "
                              "UNION ALL SELECT happened_at AS at FROM interactions)").fetchone()[0]
        start = local(oldest) if oldest else end
    else:
        start = datetime.date.fromisoformat(since)
    start = max(min(start, end), end - datetime.timedelta(days=TRENDS_MAX_DAYS))

    def bucket(day: datetime.date) -> datetime.date:
        return day - datetime.timedelta(days=day.weekday()) if by == "week" else day

    buckets = []  # type: List[datetime.date]
    day = bucket(start)
    while day <= end:
        buckets.append(day)
        day += datetime.timedelta(days=7 if by == "week" else 1)
    index = {d: i for i, d in enumerate(buckets)}

    def slot(at: str) -> Optional[int]:
        d = local(at)
        return index[bucket(d)] if start <= d <= end else None

    def zeros() -> List[int]:
        return [0] * len(buckets)

    reached = [set() for _ in buckets]  # type: List[Set[int]]
    for r in conn.execute("SELECT org_id, at FROM status_history WHERE to_status = 'won'"):
        i = slot(r["at"])
        if i is not None:
            reached[i].add(r["org_id"])
    forward = {k: zeros() for k in ("lead",) + INTRODUCER_KINDS}
    for m in _forward_moves(conn):
        i = slot(m["at"])
        if i is not None:
            forward[m["kind"]][i] += 1
    interactions = {k: zeros() for k in ("total",) + INTERACTION_TYPES}
    for r in conn.execute("SELECT type, happened_at FROM interactions"):
        i = slot(r["happened_at"])
        if i is not None:
            interactions["total"][i] += 1
            interactions[r["type"]][i] += 1
    return {
        "by": by,
        "buckets": [d.isoformat() for d in buckets],
        "leads": {"won": [len(s) for s in reached], "forward": forward["lead"]},
        "introducers": {k: forward[k] for k in INTRODUCER_KINDS},
        "interactions": interactions,
    }


def _step_contacts(conn: sqlite3.Connection, step_id: int) -> List[int]:
    return [c[0] for c in conn.execute(
        "SELECT contact_id FROM step_contacts WHERE step_id = ? ORDER BY contact_id", (step_id,))]


def calendar(conn: sqlite3.Connection, since: str, until: str, today: Optional[str] = None,
             tz: str = "Europe/Lisbon") -> Dict[str, Any]:
    """What sits on each day from `since` to `until` (YYYY-MM-DD, both included,
    days in `tz`): every planned step due then, one item per step, except a
    dropped organisation's, and every interaction that happened then, on records
    of every kind. `items` are oldest day first, next steps before interactions
    on a day, then by time and name.
    Every item has a `title`, "<Verb> <person>" in English (repo/steps.py `title`).
    A next step (`kind` `next_step`) has the step's own `id`, `type`, `channel`, `text`,
    `start_time`, `duration_minutes`, `contact_ids` and `updated_at` (what "done"
    or a new due date must send back), and `overdue`: true when it is due before
    today on a record not in NOT_CHASED. An interaction has its own `id`,
    `type`, `channel`, `at` and `updated_at`, and is never overdue. `undated` lists every
    step with no due date the same way, a dropped organisation's left out (without `kind`, `date`, `at` and the
    time), by organisation name A to Z, whatever the range. `today` is the date
    now in `tz`, so the page and the server agree on what is past."""
    first, last = datetime.date.fromisoformat(since), datetime.date.fromisoformat(until)
    if first.year < 1900 or last.year > 2999:
        raise Invalid("The calendar covers the years 1900 to 2999")
    if last < first:
        raise Invalid("`to` cannot be before `from`")
    if (last - first).days >= CALENDAR_MAX_DAYS:
        raise Invalid("The calendar covers at most %d days at a time" % CALENDAR_MAX_DAYS)
    zone = zoneinfo.ZoneInfo(tz)
    today = today or _today(tz)

    def midnight(day: datetime.date) -> str:
        start = datetime.datetime.combine(day, datetime.time(), tzinfo=zone)
        return start.astimezone(datetime.timezone.utc).isoformat(timespec="microseconds")

    org = "o.id AS org_id, o.name AS org_name, o.slug AS org_slug, o.owner_email"
    items = []  # type: List[Dict[str, Any]]
    step_cols = "s.id, s.type, s.channel, s.text, s.due, s.start_time, s.duration_minutes, s.updated_at"
    for r in conn.execute(
            "SELECT %s, %s, o.status FROM steps s JOIN organisations o ON o.id = s.org_id "
            "WHERE s.due BETWEEN ? AND ? AND o.status <> 'dropped'" % (org, step_cols), (since, until)):
        d = dict(r)
        due, status = d.pop("due"), d.pop("status")
        items.append(dict(d, kind="next_step", date=due, at=None, contact_ids=_step_contacts(conn, d["id"]),
                          title=step_rows.title(conn, d["type"], d["org_id"], d["id"], d["channel"]),
                          overdue=due < today and status not in NOT_CHASED))
    for r in conn.execute(
            "SELECT %s, i.id, i.type, i.channel, i.summary, i.happened_at, i.updated_at FROM interactions i "
            "JOIN organisations o ON o.id = i.org_id WHERE i.happened_at >= ? AND i.happened_at < ? "
            "AND i.type <> 'note'" % org,
            (midnight(first), midnight(last + datetime.timedelta(days=1)))):
        d = dict(r)
        at, summary = d.pop("happened_at"), d.pop("summary")
        day = datetime.datetime.fromisoformat(at).astimezone(zone).date().isoformat()
        items.append(dict(d, kind="interaction", date=day, text=summary, at=at, start_time=None,
                          duration_minutes=None, overdue=False, title=step_rows.title(conn, d["type"], d["org_id"], channel=d["channel"])))
    items.sort(key=lambda x: (x["date"], x["kind"] != "next_step", x["start_time"] or "", x["at"] or "",
                              x["org_name"].lower(), x["id"]))
    undated = []
    for r in conn.execute(
            "SELECT %s, s.id, s.type, s.channel, s.text, s.updated_at FROM steps s JOIN organisations o ON o.id = s.org_id "
            "WHERE s.due IS NULL AND o.status <> 'dropped' ORDER BY o.name COLLATE NOCASE, o.id, s.id" % org):
        d = dict(r)
        undated.append(dict(d, contact_ids=_step_contacts(conn, d["id"]),
                            title=step_rows.title(conn, d["type"], d["org_id"], d["id"], d["channel"])))
    return {"today": today, "items": items, "undated": undated}


UPCOMING_STEPS = 10  # how many open steps the Overview lists


def upcoming_steps(conn: sqlite3.Connection, limit: int = UPCOMING_STEPS, today: Optional[str] = None,
                   tz: str = "Europe/Lisbon") -> List[Dict[str, Any]]:
    """The open planned steps of every organisation, overdue first, then soonest
    due, undated last (ties by oldest step), at most `limit`. Steps on a record in
    NOT_CHASED (a lead still in the backlog, or lost, parked or dropped) are left
    out, the records the calendar never calls overdue. Each has the step's `id`,
    `type`, `channel`, `text`, `due`, `start_time` and `duration_minutes` (null without a time), `updated_at` (what ticking it done sends back), `contact_ids`, its organisation's `org_id`, `org_name`, `org_slug`,
    and `overdue`: true for a step due before today."""
    today = today or _today(tz)
    not_chased = ",".join("'%s'" % s for s in NOT_CHASED)
    out = []  # type: List[Dict[str, Any]]
    for r in conn.execute(
            "SELECT s.id, s.type, s.channel, s.text, s.due, s.start_time, s.duration_minutes, s.updated_at, o.id AS org_id, o.name AS org_name, o.slug AS org_slug "
            "FROM steps s JOIN organisations o ON o.id = s.org_id WHERE o.status NOT IN (%s) "
            "ORDER BY s.due IS NULL, s.due, s.id LIMIT ?" % not_chased, (limit,)):
        d = dict(r)
        d["contact_ids"] = [c[0] for c in conn.execute(
            "SELECT contact_id FROM step_contacts WHERE step_id = ? ORDER BY contact_id", (d["id"],))]
        out.append(dict(d, overdue=d["due"] is not None and d["due"] < today))
    return out
