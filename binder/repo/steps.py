"""Planned steps: what is to be done for a record, several written ahead.

A step is open until it is ticked (interactions.step_done), which logs it and
deletes it, so every row here is still to do. The first step, dated before
undated, earliest due first, then oldest, is the record's next step: its text
and due date are copied into the organisation's `next_step` and
`next_step_due` by sync(), which every write here calls inside its
transaction, so everything that reads those two columns keeps working. The
copy moves the organisation's `updated_at` only when it changes."""

import sqlite3
from typing import Any, Dict, List, Optional

from ..db import now
from ..errors import Conflict, Invalid, NotFound
from ..statuses import STEP_TYPES as TYPES, TYPE_CHANNELS, check_channel, display_verb
from . import row

FIELDS = ("type", "channel", "text", "due", "start_time", "duration_minutes")
DEFAULT_MINUTES = 30
ORDER = "due IS NULL, due, id"


def _with_contacts(conn, d: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if d is not None:
        d["contact_ids"] = [r[0] for r in conn.execute(
            "SELECT contact_id FROM step_contacts WHERE step_id = ? ORDER BY contact_id", (d["id"],))]
    return d


def title(conn, kind: Optional[str], org_id: int, step_id: Optional[int] = None,
          channel: Optional[str] = None) -> str:
    """The calendar title of a step or logged interaction, "<Verb> <person>", always in English: the verb is the type's
    (Call, Email, Message, Meeting) or, with a channel, its words ("Video call"), the person the step's first attached contact (a step given by `step_id`), else the
    organisation's primary contact, else the organisation's name. The same words on the calendar page and in the feeds."""
    who = None
    if step_id is not None:
        who = conn.execute(
            "SELECT c.name FROM step_contacts sc JOIN contacts c ON c.id = sc.contact_id WHERE sc.step_id = ? "
            "ORDER BY sc.contact_id LIMIT 1", (step_id,)).fetchone()
    if who is None:
        who = conn.execute("SELECT name FROM contacts WHERE org_id = ? AND is_primary = 1", (org_id,)).fetchone()
    if who is None:
        who = conn.execute("SELECT name FROM organisations WHERE id = ?", (org_id,)).fetchone()
    return ("%s %s" % (display_verb(kind, channel), who[0] if who else "")).strip()


def _check(conn, org_id: int, data: Dict[str, Any]) -> None:
    """Runs inside the caller's transaction, since it reads the organisation's contacts."""
    if "type" in data and data["type"] not in TYPES:
        raise Invalid("type must be one of %s" % ", ".join(TYPES))
    ids = data.get("contact_ids") or []
    if ids:
        found = conn.execute("SELECT count(*) FROM contacts WHERE org_id = ? AND id IN (%s)"
                             % ",".join("?" * len(ids)), [org_id] + list(ids)).fetchone()[0]
        if found != len(set(ids)):
            raise Invalid("Every contact must belong to this organisation")


def settle_channel(data: Dict[str, Any], current: Optional[Dict[str, Any]] = None,
                   default_type: str = "message") -> None:
    """Checks the `channel` in `data` (a new step or interaction, or a patch over `current`) against the type it will
    have. A patch that changes the type and says nothing of the channel keeps the stored one if it still fits, and
    clears it if not. The type is checked first, by the caller."""
    kind = data.get("type") or (current or {}).get("type") or default_type
    if "channel" in data:
        check_channel(kind, data["channel"])
    elif current and current.get("channel") and current["channel"] not in TYPE_CHANNELS.get(kind, ()):
        data["channel"] = None


def _set_contacts(conn, step_id: int, ids: List[int]) -> None:
    conn.execute("DELETE FROM step_contacts WHERE step_id = ?", (step_id,))
    conn.executemany("INSERT INTO step_contacts VALUES (?, ?)", [(step_id, c) for c in set(ids)])


def _timing(data: Dict[str, Any], current: Optional[Dict[str, Any]] = None) -> None:
    """Settles `start_time` and `duration_minutes` in `data` (a new step, or a patch over `current`): a time needs a
    due date and gets a length of DEFAULT_MINUTES unless given one, a length needs a time, and clearing the due date or
    the time clears what hangs on it."""
    cur = current or {}
    due = data["due"] if "due" in data else cur.get("due")
    if "start_time" in data:
        start = data["start_time"]
    elif due is None:
        start = None  # the due date was cleared, and the time with it
    else:
        start = cur.get("start_time")
    if "duration_minutes" in data and data["duration_minutes"] is not None and start is None:
        raise Invalid("duration_minutes needs a start_time")
    if start is not None and due is None:
        raise Invalid("start_time needs a due date")
    if start is None:
        mins = None
    elif data.get("duration_minutes") is not None:
        mins = data["duration_minutes"]
    else:
        mins = cur.get("duration_minutes") or DEFAULT_MINUTES
    if current is None:
        data["start_time"], data["duration_minutes"] = start, mins
    elif (start, mins) != (cur.get("start_time"), cur.get("duration_minutes")):
        data["start_time"], data["duration_minutes"] = start, mins


def list_for_org(conn: sqlite3.Connection, org_id: int) -> List[Dict[str, Any]]:
    return [_with_contacts(conn, row(r))
            for r in conn.execute("SELECT * FROM steps WHERE org_id = ? ORDER BY %s" % ORDER, (org_id,))]


def first(conn: sqlite3.Connection, org_id: int) -> Optional[Dict[str, Any]]:
    return _with_contacts(conn, row(conn.execute(
        "SELECT * FROM steps WHERE org_id = ? ORDER BY %s LIMIT 1" % ORDER, (org_id,)).fetchone()))


def get(conn: sqlite3.Connection, step_id: int) -> Dict[str, Any]:
    d = row(conn.execute("SELECT * FROM steps WHERE id = ?", (step_id,)).fetchone())
    if d is None:
        raise NotFound("No step %d" % step_id)
    return _with_contacts(conn, d)


def sync(conn: sqlite3.Connection, org_id: int, by: str, at: str) -> None:
    """Copies the first step into the organisation's next_step and next_step_due. Runs inside the caller's
    transaction."""
    s = first(conn, org_id)
    text = s["text"] if s and s["text"].strip() else None
    due = s["due"] if s else None
    cur = conn.execute("SELECT next_step, next_step_due FROM organisations WHERE id = ?", (org_id,)).fetchone()
    if cur is not None and (cur["next_step"], cur["next_step_due"]) != (text, due):
        conn.execute("UPDATE organisations SET next_step = ?, next_step_due = ?, updated_at = ?, updated_by = ? "
                     "WHERE id = ?", (text, due, at, by, org_id))


def _insert(conn, org_id: int, data: Dict[str, Any], by: str, at: str) -> int:
    """Runs inside the caller's transaction."""
    cols = [f for f in FIELDS if f in data]
    cur = conn.execute(
        "INSERT INTO steps(org_id, created_at, updated_at, updated_by, %s) VALUES (?,?,?,?,%s)"
        % (", ".join(cols), ", ".join("?" * len(cols))), [org_id, at, at, by] + [data[c] for c in cols])
    if data.get("contact_ids"):
        _set_contacts(conn, cur.lastrowid, data["contact_ids"])
    return cur.lastrowid


def _org_exists(conn, org_id: int) -> None:
    if conn.execute("SELECT 1 FROM organisations WHERE id = ?", (org_id,)).fetchone() is None:
        raise NotFound("No organisation %d" % org_id)


def set_first(conn: sqlite3.Connection, org_id: int, values: Dict[str, Any], by: str, at: str) -> None:
    """The organisation's own Next step fields, `next_step` and `next_step_due` in `values`, write its first step:
    they change it, make it when there is none, and delete it when both end up empty, which brings up the step after
    it. A step can have a due date and no words, as the two fields could. `next_step_time` (HH:MM),
    `next_step_type` and `next_step_channel` write its start time, type and channel; left out, they stay as they are
    (a channel that no longer fits a new type is cleared). Runs inside the caller's
    transaction; sync() after it."""
    step = first(conn, org_id)
    text = values["next_step"] if "next_step" in values else (step["text"] if step else None)
    due = values["next_step_due"] if "next_step_due" in values else (step["due"] if step else None)
    text = text or ""
    extra: Dict[str, Any] = {}
    if "next_step_time" in values:
        extra["start_time"] = values["next_step_time"]
    if values.get("next_step_type") is not None:
        extra["type"] = values["next_step_type"]
    if "next_step_channel" in values:
        extra["channel"] = values["next_step_channel"]
    if step is None:
        if text.strip() or due:
            data = dict(extra, text=text, due=due)
            _check(conn, org_id, data)
            settle_channel(data)
            _timing(data)
            _insert(conn, org_id, data, by, at)
        elif extra.get("start_time"):
            raise Invalid("start_time needs a due date")
        elif "type" in extra:
            raise Invalid("next_step_type needs a next step or a due date")
        elif extra.get("channel") is not None:
            raise Invalid("next_step_channel needs a next step or a due date")
    elif not text.strip() and due is None:
        conn.execute("DELETE FROM steps WHERE id = ?", (step["id"],))
    else:
        data = dict(extra)
        if text != step["text"]:
            data["text"] = text
        if due != step["due"]:
            data["due"] = due
        _check(conn, org_id, data)
        settle_channel(data, step)
        _timing(data, step)  # no due date, no time: the time and length go with it
        if "type" in data and data["type"] == step["type"]:
            del data["type"]
        data = {k: v for k, v in data.items() if v != step.get(k)}
        if data:
            data["updated_at"], data["updated_by"] = at, by
            conn.execute("UPDATE steps SET %s WHERE id = ?" % ", ".join("%s = ?" % k for k in data),
                         list(data.values()) + [step["id"]])


def create(conn: sqlite3.Connection, org_id: int, data: Dict[str, Any], by: str) -> Dict[str, Any]:
    data = dict(data, text=data["text"].strip())
    _timing(data)
    at = now()
    conn.execute("BEGIN IMMEDIATE")
    try:
        _org_exists(conn, org_id)
        _check(conn, org_id, data)
        settle_channel(data)
        new_id = _insert(conn, org_id, data, by, at)
        sync(conn, org_id, by, at)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, new_id)


def update(conn: sqlite3.Connection, step_id: int, patch: Dict[str, Any], by: str) -> Dict[str, Any]:
    expected = patch.pop("updated_at")
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = get(conn, step_id)
        if current["updated_at"] != expected:
            raise Conflict(current)
        _check(conn, current["org_id"], patch)
        sets: Dict[str, Any] = {k: v for k, v in patch.items() if k in FIELDS}
        settle_channel(sets, current)
        _timing(sets, current)
        if "text" in sets:
            sets["text"] = sets["text"].strip()
        at = now()
        sets["updated_at"], sets["updated_by"] = at, by
        conn.execute("UPDATE steps SET %s WHERE id = ?" % ", ".join("%s = ?" % k for k in sets),
                     list(sets.values()) + [step_id])
        if patch.get("contact_ids") is not None:
            _set_contacts(conn, step_id, patch["contact_ids"])
        sync(conn, current["org_id"], by, at)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, step_id)


def delete(conn: sqlite3.Connection, step_id: int, by: str) -> None:
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = get(conn, step_id)
        conn.execute("DELETE FROM steps WHERE id = ?", (step_id,))
        sync(conn, current["org_id"], by, now())
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
