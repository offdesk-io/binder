import datetime
import sqlite3
import zoneinfo
from typing import Any, Dict, List, Optional

from ..db import now
from ..errors import Conflict, Invalid, NotFound
from ..statuses import INTERACTION_TYPES as TYPES
from . import orgs, row, steps

DEFAULT_TZ = "Europe/Lisbon"
FIELDS = ("type", "channel", "summary", "happened_at", "next_step", "next_step_due")


def _with_contacts(conn, d: Dict[str, Any]) -> Dict[str, Any]:
    d["contact_ids"] = [r[0] for r in conn.execute(
        "SELECT contact_id FROM interaction_contacts WHERE interaction_id = ? ORDER BY contact_id", (d["id"],))]
    return d


def _check(conn, org_id: int, data: Dict[str, Any]) -> None:
    if "type" in data and data["type"] not in TYPES:
        raise Invalid("type must be one of %s" % ", ".join(TYPES))
    ids = data.get("contact_ids") or []
    if ids:
        found = conn.execute("SELECT count(*) FROM contacts WHERE org_id = ? AND id IN (%s)"
                             % ",".join("?" * len(ids)), [org_id] + list(ids)).fetchone()[0]
        if found != len(set(ids)):
            raise Invalid("Every contact must belong to this organisation")


def _set_contacts(conn, interaction_id: int, ids: List[int]) -> None:
    conn.execute("DELETE FROM interaction_contacts WHERE interaction_id = ?", (interaction_id,))
    conn.executemany("INSERT INTO interaction_contacts VALUES (?, ?)", [(interaction_id, c) for c in set(ids)])


def _insert(conn, org_id: int, data: Dict[str, Any], by: str, at: str) -> int:
    """Runs inside the caller's transaction."""
    cols = [f for f in FIELDS if f in data]
    cur = conn.execute(
        "INSERT INTO interactions(org_id, author_email, created_at, updated_at, updated_by, %s) "
        "VALUES (?,?,?,?,?,%s)" % (", ".join(cols), ", ".join("?" * len(cols))),
        [org_id, by, at, at, by] + [data[c] for c in cols])
    _set_contacts(conn, cur.lastrowid, data.get("contact_ids") or [])
    return cur.lastrowid


def get(conn: sqlite3.Connection, interaction_id: int) -> Dict[str, Any]:
    d = row(conn.execute("SELECT * FROM interactions WHERE id = ?", (interaction_id,)).fetchone())
    if d is None:
        raise NotFound("No interaction %d" % interaction_id)
    return _with_contacts(conn, d)


def list_for_org(conn: sqlite3.Connection, org_id: int, limit: Optional[int] = None) -> List[Dict[str, Any]]:
    orgs.get(conn, org_id)
    sql = "SELECT * FROM interactions WHERE org_id = ? ORDER BY happened_at DESC, id DESC"
    args: List[Any] = [org_id]
    if limit:
        sql += " LIMIT ?"
        args.append(limit)
    return [_with_contacts(conn, row(r)) for r in conn.execute(sql, args)]


def list_for_contact(conn: sqlite3.Connection, contact_id: int) -> List[Dict[str, Any]]:
    if conn.execute("SELECT id FROM contacts WHERE id = ?", (contact_id,)).fetchone() is None:
        raise NotFound("No contact %d" % contact_id)
    return [_with_contacts(conn, row(r)) for r in conn.execute(
        "SELECT i.* FROM interactions i JOIN interaction_contacts ic ON ic.interaction_id = i.id "
        "WHERE ic.contact_id = ? ORDER BY i.happened_at DESC, i.id DESC", (contact_id,))]


def create(conn: sqlite3.Connection, org_id: int, data: Dict[str, Any], by: str) -> Dict[str, Any]:
    at = now()
    data["happened_at"] = data.get("happened_at") or at
    conn.execute("BEGIN IMMEDIATE")
    try:
        orgs.get(conn, org_id)
        _check(conn, org_id, data)  # contact ownership is checked under the write lock
        steps.settle_channel(data)
        new_id = _insert(conn, org_id, data, by, at)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, new_id)


def _step_time(step: Dict[str, Any], tz: str) -> Optional[str]:
    """When a step with a due date and a start time was to happen: that day and HH:MM in `tz`, as UTC. None for a
    step with no time."""
    if not step.get("start_time") or not step.get("due"):
        return None
    local = datetime.datetime.combine(datetime.date.fromisoformat(step["due"]),
                                      datetime.time.fromisoformat(step["start_time"]), tzinfo=zoneinfo.ZoneInfo(tz))
    return local.astimezone(datetime.timezone.utc).isoformat(timespec="microseconds")


def _finish(conn, step: Dict[str, Any], by: str, tz: str = DEFAULT_TZ) -> None:
    """Logs a planned step, as an interaction of its type and channel, "<text>", deletes it and brings up the next one. A
    step with a time is logged at that day and time in `tz`, any other now. Runs inside the caller's transaction."""
    text = step["text"].strip()
    if not text:
        raise Invalid("There is no next step to mark done")
    at = now()
    _insert(conn, step["org_id"], {"type": step["type"], "channel": step.get("channel"), "summary": text, "happened_at": _step_time(step, tz) or at,
                                  "contact_ids": step.get("contact_ids") or []}, by, at)
    conn.execute("DELETE FROM steps WHERE id = ?", (step["id"],))
    steps.sync(conn, step["org_id"], by, at)


def next_step_done(conn: sqlite3.Connection, org_id: int, expected: str, by: str, tz: str = DEFAULT_TZ) -> Dict[str, Any]:
    """Marks the record's next step done, its first planned step (repo/steps.py), against the organisation's
    `updated_at`: logs it and deletes it, all or nothing, and the step after it becomes the next step. Gives back the
    organisation."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = orgs.get(conn, org_id)
        if current["updated_at"] != expected:
            raise Conflict(current)
        step = steps.first(conn, org_id)
        if step is None:
            raise Invalid("There is no next step to mark done")
        _finish(conn, step, by, tz)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return orgs.get(conn, org_id)


def step_done(conn: sqlite3.Connection, step_id: int, expected: str, by: str, tz: str = DEFAULT_TZ) -> Dict[str, Any]:
    """Ticks one planned step, against its own `updated_at`: logs it and deletes it, all or nothing. Gives back the
    organisation."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        step = steps.get(conn, step_id)
        if step["updated_at"] != expected:
            raise Conflict(step)
        _finish(conn, step, by, tz)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return orgs.get(conn, step["org_id"])


def update(conn: sqlite3.Connection, interaction_id: int, patch: Dict[str, Any], by: str) -> Dict[str, Any]:
    expected = patch.pop("updated_at")
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = get(conn, interaction_id)
        if current["updated_at"] != expected:
            raise Conflict(current)
        _check(conn, current["org_id"], patch)
        sets = {k: v for k, v in patch.items() if k in FIELDS}
        steps.settle_channel(sets, current)
        sets["updated_at"], sets["updated_by"] = now(), by
        conn.execute("UPDATE interactions SET %s WHERE id = ?" % ", ".join("%s = ?" % k for k in sets),
                     list(sets.values()) + [interaction_id])
        if patch.get("contact_ids") is not None:
            _set_contacts(conn, interaction_id, patch["contact_ids"])
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, interaction_id)


def delete(conn: sqlite3.Connection, interaction_id: int) -> None:
    if conn.execute("DELETE FROM interactions WHERE id = ?", (interaction_id,)).rowcount == 0:
        raise NotFound("No interaction %d" % interaction_id)
