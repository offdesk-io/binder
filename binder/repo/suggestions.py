"""Suggested messages: text written for a record (lead, client, partner or referrer), or for one of its steps, waiting to be read and sent.

Nothing here sends anything. A message is `open` until it is dismissed, or marked sent, which logs it in the timeline
as a `message` interaction ("Sent: <text>", with the contact it was for and how it went) in the same write. A sent or dismissed row is
kept, so a runner can tell what it has already suggested. `add()` is the one way in, for the page, the API and the
runner alike."""

import sqlite3
from typing import Any, Dict, List, Optional

from ..db import now
from ..errors import Conflict, Invalid, NotFound
from ..statuses import CHANNELS, KINDS, SUGGEST_STATUSES, TYPE_CHANNELS
from . import interactions, orgs, row

LIMIT = 100  # the most open messages one list gives back


def _out(conn, d: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """The row with the names it points at, for a list that mixes organisations."""
    if d is None:
        return None
    d["draft"] = bool(d["draft"])
    o = conn.execute("SELECT name, slug FROM organisations WHERE id = ?", (d["org_id"],)).fetchone()
    d["org_name"], d["org_slug"] = (o["name"], o["slug"]) if o else (None, None)
    c = conn.execute("SELECT name FROM contacts WHERE id = ?", (d["contact_id"],)).fetchone() if d["contact_id"] else None
    d["contact_name"] = c["name"] if c else None
    return d


def get(conn: sqlite3.Connection, suggestion_id: int) -> Dict[str, Any]:
    d = _out(conn, row(conn.execute("SELECT * FROM suggested_messages WHERE id = ?", (suggestion_id,)).fetchone()))
    if d is None:
        raise NotFound("No suggested message %d" % suggestion_id)
    return d


def list_for_org(conn: sqlite3.Connection, org_id: int) -> List[Dict[str, Any]]:
    """The organisation's open messages, newest first."""
    orgs.get(conn, org_id)
    return [_out(conn, row(r)) for r in conn.execute(
        "SELECT * FROM suggested_messages WHERE org_id = ? AND state = 'open' ORDER BY created_at DESC, id DESC "
        "LIMIT ?", (org_id, LIMIT))]


def list_open(conn: sqlite3.Connection, limit: int = LIMIT) -> List[Dict[str, Any]]:
    """Every open message, newest first, for the Overview. A record that is lost, parked, dropped or past has its
    messages left off here, and they stay in the table: reopen the record and its draft is back. A paused record's
    messages show."""
    clauses, args = [], []  # type: List[str], List[Any]
    for kind in KINDS:
        marks = ",".join("?" * len(SUGGEST_STATUSES[kind]))
        clauses.append("(o.kind = ? AND o.status IN (%s))" % marks)
        args += [kind] + list(SUGGEST_STATUSES[kind])
    sql = ("SELECT m.* FROM suggested_messages m JOIN organisations o ON o.id = m.org_id WHERE m.state = 'open' AND (%s) "
           "ORDER BY m.created_at DESC, m.id DESC LIMIT ?" % " OR ".join(clauses))
    return [_out(conn, row(r)) for r in conn.execute(sql, args + [limit])]


def _check(conn, org_id: int, data: Dict[str, Any]) -> None:
    if not (data.get("text") or "").strip():
        raise Invalid("text cannot be empty")
    if data.get("channel") is not None and data["channel"] not in CHANNELS:
        raise Invalid("channel must be one of %s" % ", ".join(CHANNELS))
    if data.get("contact_id") is not None and conn.execute(
            "SELECT 1 FROM contacts WHERE id = ? AND org_id = ?", (data["contact_id"], org_id)).fetchone() is None:
        raise Invalid("The contact must belong to this organisation")
    if data.get("step_id") is not None:
        if conn.execute("SELECT 1 FROM steps WHERE id = ? AND org_id = ?", (data["step_id"], org_id)).fetchone() is None:
            raise Invalid("The step must belong to this organisation")
        if conn.execute("SELECT 1 FROM suggested_messages WHERE step_id = ?", (data["step_id"],)).fetchone():
            raise Conflict(None, "This step already has a suggested message")


def add(conn: sqlite3.Connection, org_id: int, data: Dict[str, Any], by: str) -> Dict[str, Any]:
    """Writes an open suggestion for the organisation and gives it back. `data` has `text`, and may have `contact_id`
    (a contact of the organisation), `channel` (one of the channels), `reason` (a line on why now), `step_id` (a step
    of the organisation the message is for, which can have only one) and `draft` (default True). This is what a runner calls."""
    data = dict(data, text=(data.get("text") or "").strip())
    at = now()
    conn.execute("BEGIN IMMEDIATE")
    try:
        orgs.get(conn, org_id)
        _check(conn, org_id, data)
        cur = conn.execute(
            "INSERT INTO suggested_messages(org_id, contact_id, text, channel, reason, draft, created_at, updated_at, "
            "updated_by, step_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (org_id, data.get("contact_id"), data["text"], data.get("channel"), data.get("reason"),
             1 if data.get("draft", True) else 0, at, at, by, data.get("step_id")))
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, cur.lastrowid)


def _sent_channel(conn, suggestion: Dict[str, Any]) -> Optional[str]:
    """How a message marked sent went: its step's channel while that step is there, else the suggestion's, whichever
    first fits a message; else null."""
    r = conn.execute("SELECT channel FROM steps WHERE id = ?", (suggestion["step_id"],)).fetchone()
    for channel in (r["channel"] if r else None, suggestion["channel"]):
        if channel in TYPE_CHANNELS["message"]:
            return channel
    return None


def _close(conn, suggestion_id: int, expected: str, by: str, state: str, log: bool) -> Dict[str, Any]:
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = get(conn, suggestion_id)
        if current["updated_at"] != expected:
            raise Conflict(current)
        if current["state"] != "open":
            raise Conflict(current, "Already %s" % current["state"])
        at = now()
        if log:
            interactions._insert(conn, current["org_id"], {
                "type": "message", "channel": _sent_channel(conn, current), "summary": "Sent: %s" % current["text"], "happened_at": at,
                "contact_ids": [current["contact_id"]] if current["contact_id"] else []}, by, at)
        conn.execute("UPDATE suggested_messages SET state = ?, updated_at = ?, updated_by = ? WHERE id = ?",
                     (state, at, by, suggestion_id))
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, suggestion_id)


def dismiss(conn: sqlite3.Connection, suggestion_id: int, expected: str, by: str) -> Dict[str, Any]:
    """Takes an open message off the lists, against its `updated_at`. The row stays, as `dismissed`."""
    return _close(conn, suggestion_id, expected, by, "dismissed", False)


def mark_sent(conn: sqlite3.Connection, suggestion_id: int, expected: str, by: str) -> Dict[str, Any]:
    """Says an open message was sent: logs a `message` interaction, "Sent: <text>", with its contact, and takes it off
    the lists, all or nothing. The row stays, as `sent`."""
    return _close(conn, suggestion_id, expected, by, "sent", True)
