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
from ..statuses import INTERACTION_TYPES as TYPES
from . import row

FIELDS = ("type", "text", "due", "start_time", "duration_minutes")
DEFAULT_MINUTES = 60
ORDER = "due IS NULL, due, id"


def _check(data: Dict[str, Any]) -> None:
    if "type" in data and data["type"] not in TYPES:
        raise Invalid("type must be one of %s" % ", ".join(TYPES))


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
    return [row(r) for r in conn.execute("SELECT * FROM steps WHERE org_id = ? ORDER BY %s" % ORDER, (org_id,))]


def first(conn: sqlite3.Connection, org_id: int) -> Optional[Dict[str, Any]]:
    return row(conn.execute("SELECT * FROM steps WHERE org_id = ? ORDER BY %s LIMIT 1" % ORDER, (org_id,)).fetchone())


def get(conn: sqlite3.Connection, step_id: int) -> Dict[str, Any]:
    d = row(conn.execute("SELECT * FROM steps WHERE id = ?", (step_id,)).fetchone())
    if d is None:
        raise NotFound("No step %d" % step_id)
    return d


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
    return cur.lastrowid


def _org_exists(conn, org_id: int) -> None:
    if conn.execute("SELECT 1 FROM organisations WHERE id = ?", (org_id,)).fetchone() is None:
        raise NotFound("No organisation %d" % org_id)


def set_first(conn: sqlite3.Connection, org_id: int, values: Dict[str, Any], by: str, at: str) -> None:
    """The organisation's own Next step fields, `next_step` and `next_step_due` in `values`, write its first step:
    they change it, make it when there is none, and delete it when both end up empty, which brings up the step after
    it. A step can have a due date and no words, as the two fields could. Runs inside the caller's transaction;
    sync() after it."""
    step = first(conn, org_id)
    text = values["next_step"] if "next_step" in values else (step["text"] if step else None)
    due = values["next_step_due"] if "next_step_due" in values else (step["due"] if step else None)
    text = text or ""
    if step is None:
        if text.strip() or due:
            _insert(conn, org_id, {"text": text, "due": due}, by, at)
    elif not text.strip() and due is None:
        conn.execute("DELETE FROM steps WHERE id = ?", (step["id"],))
    elif (text, due) != (step["text"], step["due"]):
        # no due date, no time: the time and length go with it
        clock = (step["start_time"], step["duration_minutes"]) if due is not None else (None, None)
        conn.execute("UPDATE steps SET text = ?, due = ?, start_time = ?, duration_minutes = ?, updated_at = ?, "
                     "updated_by = ? WHERE id = ?", (text, due) + clock + (at, by, step["id"]))


def create(conn: sqlite3.Connection, org_id: int, data: Dict[str, Any], by: str) -> Dict[str, Any]:
    _check(data)
    data = dict(data, text=data["text"].strip())
    _timing(data)
    at = now()
    conn.execute("BEGIN IMMEDIATE")
    try:
        _org_exists(conn, org_id)
        new_id = _insert(conn, org_id, data, by, at)
        sync(conn, org_id, by, at)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, new_id)


def update(conn: sqlite3.Connection, step_id: int, patch: Dict[str, Any], by: str) -> Dict[str, Any]:
    expected = patch.pop("updated_at")
    _check(patch)
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = get(conn, step_id)
        if current["updated_at"] != expected:
            raise Conflict(current)
        sets: Dict[str, Any] = {k: v for k, v in patch.items() if k in FIELDS}
        _timing(sets, current)
        if "text" in sets:
            sets["text"] = sets["text"].strip()
        at = now()
        sets["updated_at"], sets["updated_by"] = at, by
        conn.execute("UPDATE steps SET %s WHERE id = ?" % ", ".join("%s = ?" % k for k in sets),
                     list(sets.values()) + [step_id])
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
