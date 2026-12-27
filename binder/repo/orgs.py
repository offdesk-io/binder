import json
import re
import sqlite3
import unicodedata
from typing import Any, Dict, List, Optional, Sequence

from ..db import now
from ..errors import Conflict, Invalid, NotFound
from ..statuses import INTRODUCER_KINDS, SECTORS, check_transition, initial_status, statuses_for
from . import hooks as hook_queue, like, row, steps as step_rows

FIELDS = ("name", "website", "sector", "size", "location", "phone", "owner_email", "source",
          "value_estimate", "tags", "summary", "next_step", "next_step_due", "introduced_by_id", "works_at")
# The single Next step fields write the first planned step (repo/steps.py), which is copied back into them.
STEP_FIELDS = ("next_step", "next_step_due", "next_step_time", "next_step_type", "next_step_channel")
# A referrer is a person: these fields live on its primary contact, and these are refused on the record.
PERSON_FIELDS = ("email", "phone", "linkedin_url")
NOT_FOR_REFERRERS = ("website", "size", "sector")
# A referrer is a person and every other kind a company, and a record never crosses between the two.
_ACROSS = ("A %s cannot become a %s: a referrer is a person and a lead, client or partner is a company. "
           "Add a new record of the right kind instead")

LAST_CONTACT = "(SELECT max(happened_at) FROM interactions i WHERE i.org_id = o.id)"
# The partner or referrer who introduced this record, and the leads and clients
# a partner or referrer introduced (always empty for a lead or client), as JSON.
INTRODUCED_BY = ("(SELECT json_object('id', b.id, 'slug', b.slug, 'name', b.name, 'kind', b.kind) "
                 "FROM organisations b WHERE b.id = o.introduced_by_id)")
INTRODUCED = ("(SELECT json_group_array(json_object('id', x.id, 'slug', x.slug, 'name', x.name, 'kind', x.kind, "
              "'status', x.status)) FROM organisations x WHERE x.introduced_by_id = o.id)")
# When the record was last moved to `won`, so the Pipeline can show won clients.
WON_AT = "(SELECT max(at) FROM status_history h WHERE h.org_id = o.id AND h.to_status = 'won')"
# A referrer's own contact details, from its primary contact. Null for every other kind.
PERSON = ("(SELECT json_object('contact_id', c.id, 'email', c.email, 'phone', c.phone, 'linkedin_url', "
          "c.linkedin_url) FROM contacts c WHERE o.kind = 'referrer' AND c.org_id = o.id AND c.is_primary = 1)")
# Every planned step, still to do, as JSON; _out puts them in order (steps.ORDER).
STEPS = ("(SELECT json_group_array(json_object('id', s.id, 'org_id', s.org_id, 'type', s.type, 'channel', s.channel, 'text', s.text, "
         "'due', s.due, 'start_time', s.start_time, 'duration_minutes', s.duration_minutes, 'created_at', s.created_at, 'updated_at', s.updated_at, 'updated_by', s.updated_by, "
         "'contact_ids', json((SELECT json_group_array(contact_id) FROM "
         "(SELECT contact_id FROM step_contacts WHERE step_id = s.id ORDER BY contact_id))))) "
         "FROM steps s WHERE s.org_id = o.id)")
COLUMNS = ("o.*, %s AS last_contact, %s AS won_at, %s AS introduced_by, %s AS introduced, %s AS person, "
           "%s AS steps" % (LAST_CONTACT, WON_AT, INTRODUCED_BY, INTRODUCED, PERSON, STEPS))

BOARD_ORDER = "board_position, id"


def slugify(text: str) -> str:
    ascii_ = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_.lower()).strip("-") or "org"


def _unique_slug(conn: sqlite3.Connection, base: str) -> str:
    slug, n = base, 1
    while conn.execute("SELECT 1 FROM organisations WHERE slug = ?", (slug,)).fetchone():
        n += 1
        slug = "%s-%d" % (base, n)
    return slug


def _out(r: Optional[sqlite3.Row]) -> Optional[Dict[str, Any]]:
    d = row(r)
    if d is not None:
        d["tags"] = json.loads(d["tags"])
        d["introduced_by"] = json.loads(d["introduced_by"]) if d["introduced_by"] else None
        d["introduced"] = sorted(json.loads(d["introduced"]), key=lambda x: (x["name"].lower(), x["id"]))
        d["person"] = json.loads(d["person"]) if d["person"] else None
        d["steps"] = sorted(json.loads(d["steps"]), key=lambda x: (x["due"] is None, x["due"] or "", x["id"]))
        d.pop("person_contact_id", None)  # bookkeeping for renames, not part of the record
        d.pop("board_position", None)  # a move renumbers its column, so only the order means anything (sort=board)
    return d


def _history(conn, org_id: int, frm: Optional[str], to: str, by: str, at: str) -> None:
    conn.execute("INSERT INTO status_history(org_id, from_status, to_status, at, by_email) VALUES (?,?,?,?,?)",
                 (org_id, frm, to, at, by))


def _top(conn, kind: str, status: str) -> int:
    """The board position above every card in a column."""
    return conn.execute("SELECT coalesce(min(board_position), 1) - 1 FROM organisations WHERE kind = ? AND status = ?",
                        (kind, status)).fetchone()[0]


def _put_beside(conn, org_id: int, before: Optional[int], after: Optional[int]) -> None:
    """Puts a card just above `before`, or just under `after` when `before` is not in its column. With neither there
    it stays where it is. Only board positions are written: the records themselves have not changed."""
    kind, status = conn.execute("SELECT kind, status FROM organisations WHERE id = ?", (org_id,)).fetchone()
    if kind == "client":  # Won runs newest first
        return
    column = [r["id"] for r in conn.execute(
        "SELECT id FROM organisations WHERE kind = ? AND status = ? ORDER BY %s" % BOARD_ORDER, (kind, status))]
    cards = [i for i in column if i != org_id]
    if before in cards:
        at = cards.index(before)
    elif after in cards:
        at = cards.index(after) + 1
    else:
        return
    cards.insert(at, org_id)
    if cards != column:
        conn.executemany("UPDATE organisations SET board_position = ? WHERE id = ? AND board_position <> ?",
                         [(n, i, n) for n, i in enumerate(cards, 1)])


def _check_introducer(conn, kind: str, introducer_id: Optional[int], org_id: Optional[int] = None) -> None:
    """Only a lead or client has an introducer, and it is a partner or referrer other than itself."""
    if introducer_id is None:
        return
    if kind in INTRODUCER_KINDS:
        raise Invalid("A %s is not introduced by anyone: only leads and clients are" % kind)
    if introducer_id == org_id:
        raise Invalid("An organisation cannot introduce itself")
    r = conn.execute("SELECT kind FROM organisations WHERE id = ?", (introducer_id,)).fetchone()
    if r is None:
        raise Invalid("No organisation %d to have introduced this one" % introducer_id)
    if r["kind"] not in INTRODUCER_KINDS:
        raise Invalid("Organisation %d is a %s: only a partner or referrer introduces" % (introducer_id, r["kind"]))


def _check_fields(kind: str, data: Dict[str, Any], person: Optional[Dict[str, Any]],
                  owners: Sequence[str]) -> None:
    """`data` holds only the fields being written. `owners` is the BINDER_OWNERS emails, passed on
    every path (API and scripts alike)."""
    if data.get("sector") not in (None,) + SECTORS:
        raise Invalid("sector must be one of %s, or null" % ", ".join(SECTORS))
    if kind == "referrer":
        refused = [f for f in NOT_FOR_REFERRERS if data.get(f) is not None]
        if refused:
            raise Invalid("A referrer is a person and has no %s" % " or ".join(refused))
        if data.get("value_estimate") is not None:
            raise Invalid("A referrer is a person and has no value: only leads, clients and partners have one")
    else:
        if person:  # an empty `person` is the same as none
            raise Invalid("Only a referrer has person fields")
        if data.get("works_at") is not None:
            raise Invalid("Only a referrer has works_at: a %s is a company, and what it does goes in its summary" % kind)
    owner = data.get("owner_email")
    if owner is not None and owner not in owners:
        raise Invalid("Handled by must be one of the team (%s), or nobody" % (", ".join(owners) or "none set"))


def _person(conn, org_id: int, name: str, person: Dict[str, Any], rename: bool, by: str, at: str) -> None:
    """A referrer has a contact of its own, tracked in `person_contact_id`: the one made for it, or the primary
    when it became a referrer. With none tracked, the primary is adopted, or one is made, named after it and
    primary. `rename` carries a new record name over to the tracked contact only. The person fields sent are
    written to the primary contact, which is what `person` reads."""
    own = conn.execute("SELECT person_contact_id FROM organisations WHERE id = ?", (org_id,)).fetchone()[0]
    primary = conn.execute("SELECT id FROM contacts WHERE org_id = ? AND is_primary = 1", (org_id,)).fetchone()
    fields = {k: v for k, v in person.items() if k in PERSON_FIELDS}
    if primary is None:
        made = dict(fields, name=name)
        cols = list(made)
        cur = conn.execute("INSERT INTO contacts(org_id, is_primary, created_at, updated_at, updated_by, %s) "
                           "VALUES (?,1,?,?,?,%s)" % (", ".join(cols), ", ".join("?" * len(cols))),
                           [org_id, at, at, by] + [made[c] for c in cols])
        conn.execute("UPDATE organisations SET person_contact_id = ? WHERE id = ?", (cur.lastrowid, org_id))
        return
    if own is None:
        conn.execute("UPDATE organisations SET person_contact_id = ? WHERE id = ?", (primary["id"], org_id))
        own = primary["id"]
    if rename:
        conn.execute("UPDATE contacts SET name = ?, updated_at = ?, updated_by = ? WHERE id = ?", (name, at, by, own))
    if fields:
        fields["updated_at"], fields["updated_by"] = at, by
        conn.execute("UPDATE contacts SET %s WHERE id = ?" % ", ".join("%s = ?" % k for k in fields),
                     list(fields.values()) + [primary["id"]])


def get(conn: sqlite3.Connection, org_id: int) -> Dict[str, Any]:
    d = _out(conn.execute("SELECT %s FROM organisations o WHERE o.id = ?" % COLUMNS, (org_id,)).fetchone())
    if d is None:
        raise NotFound("No organisation %d" % org_id)
    return d


def get_by_slug(conn: sqlite3.Connection, slug: str) -> Dict[str, Any]:
    r = conn.execute("SELECT id FROM organisations WHERE slug = ?", (slug,)).fetchone()
    if r is None:
        raise NotFound("No organisation %r" % slug)
    return get(conn, r["id"])


def create(conn: sqlite3.Connection, data: Dict[str, Any], by: str,
           owners: Sequence[str]) -> Dict[str, Any]:
    """A record with no owner is handled by whoever creates it, when they are
    one of `owners`, else nobody; `owner_email: None` is nobody and an owner off the list is refused. A referrer gets its primary
    contact, with any `person` fields, in the same transaction. `status` starts the
    record at one of its kind's statuses instead of the first; the check is on the
    fixed lists, so it fails before the transaction opens and nothing is written."""
    kind = data.pop("kind", "lead") or "lead"
    status = data.pop("status", None) or initial_status(kind)
    if status not in statuses_for(kind):
        raise Invalid("%r is not a %s status" % (status, kind))
    if kind == "lead" and status == "won":
        raise Invalid("A lead becomes a client by being moved to won, not by being created there")
    person = data.pop("person", None) or {}
    if data.get("introduced_by_id") is None:
        data.pop("introduced_by_id", None)
    requested_slug = data.pop("slug", None)
    step = {k: data.pop(k) for k in STEP_FIELDS if k in data}
    # Not sent means the creator, when they are on the list; an explicit null means nobody.
    if "owner_email" not in data:
        data["owner_email"] = by if by in owners else None
    _check_fields(kind, data, person, owners)
    data["tags"] = json.dumps(data.get("tags") or [])
    at = now()
    cols = [f for f in FIELDS if f in data]
    conn.execute("BEGIN IMMEDIATE")  # slug lookup and insert under one write lock
    try:
        _check_introducer(conn, kind, data.get("introduced_by_id"))
        slug = _unique_slug(conn, slugify(requested_slug or data["name"]))
        cur = conn.execute(
            "INSERT INTO organisations(slug, kind, status, board_position, created_at, updated_at, updated_by, %s) "
            "VALUES (?,?,?,?,?,?,?,%s)" % (", ".join(cols), ", ".join("?" * len(cols))),
            [slug, kind, status, _top(conn, kind, status), at, at, by] + [data[c] for c in cols])
        _history(conn, cur.lastrowid, None, status, by, at)
        if kind == "referrer":
            _person(conn, cur.lastrowid, data["name"], person, False, by, at)
        if step:
            step_rows.set_first(conn, cur.lastrowid, step, by, at)
            step_rows.sync(conn, cur.lastrowid, by, at)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, cur.lastrowid)


def _change(conn: sqlite3.Connection, current: Dict[str, Any], patch: Dict[str, Any], by: str,
            owners: Sequence[str], events: bool) -> None:
    """The writes of `update`, inside the caller's transaction."""
    org_id = current["id"]
    expected = patch.pop("updated_at")
    person = patch.pop("person", None) or {}
    if current["updated_at"] != expected:
        raise Conflict(current)
    at = now()
    sets: Dict[str, Any] = {k: v for k, v in patch.items() if k in FIELDS and k not in STEP_FIELDS}
    step = {k: v for k, v in patch.items() if k in STEP_FIELDS}
    if "tags" in sets:
        sets["tags"] = json.dumps(sets["tags"] or [])
    kind, status = current["kind"], current["status"]
    new_kind = patch.get("kind")
    kind_changed = bool(new_kind) and new_kind != kind
    if kind_changed and (new_kind == "referrer") != (kind == "referrer"):
        raise Invalid(_ACROSS % (kind, new_kind))
    if kind_changed:
        kind, status = new_kind, initial_status(new_kind)
    new_status = patch.get("status")
    if new_status and (kind_changed or new_status != current["status"]):
        kind, status = check_transition(kind, new_status)
    if kind_changed or status != current["status"]:
        sets["kind"], sets["status"] = kind, status
        sets["board_position"] = _top(conn, kind, status)
        _history(conn, org_id, current["status"], new_status or status, by, at)
    if kind in INTRODUCER_KINDS and "introduced_by_id" not in sets and current["introduced_by_id"] is not None:
        sets["introduced_by_id"] = None
    if "introduced_by_id" in sets or kind_changed:
        _check_introducer(conn, kind, sets.get("introduced_by_id", current["introduced_by_id"]), org_id)
    _check_fields(kind, sets, person, owners)
    if kind == "referrer":
        name = sets.get("name", current["name"])
        _person(conn, org_id, name, person, name != current["name"], by, at)
    if kind_changed and current["kind"] in INTRODUCER_KINDS and kind not in INTRODUCER_KINDS:
        conn.execute("UPDATE organisations SET introduced_by_id = NULL, updated_at = ?, updated_by = ? "
                     "WHERE introduced_by_id = ?", (at, by, org_id))
    sets["updated_at"], sets["updated_by"] = at, by
    conn.execute("UPDATE organisations SET %s WHERE id = ?" % ", ".join("%s = ?" % k for k in sets),
                 list(sets.values()) + [org_id])
    if step:
        step_rows.set_first(conn, org_id, step, by, at)
        step_rows.sync(conn, org_id, by, at)
    if events and (kind_changed or status != current["status"]):
        to = new_status or status
        hook_queue.queue(conn, "org.won" if to == "won" else "org.moved", {
            "org": {"id": org_id, "slug": current["slug"], "name": sets.get("name", current["name"]),
                    "kind": kind, "status": status},
            "from": current["status"], "to": to, "by": by}, at)


def update(conn: sqlite3.Connection, org_id: int, patch: Dict[str, Any], by: str,
           owners: Sequence[str], events: bool = False) -> Dict[str, Any]:
    """A PATCH may change the kind among lead, client and partner, to fix a
    record filed as the wrong one. The record then takes the new kind's first
    status, or `status` from the same PATCH checked against the new kind, and
    history records the move like any status change. A partner has no
    introducer, so becoming one clears it; a partner that becomes a lead or
    client no longer introduces anyone, so the records it introduced lose their
    link. A referrer is a person and the other kinds are companies, so a change
    of kind into or out of referrer is refused.

    A referrer keeps one primary contact: made, named after it, if it has none,
    renamed with it, and holding the `person` fields.

    A record that changes column on the board, by status or kind, goes to the top of the new one.

    With `events` (the core's webhook is set), a change of status queues an
    event for the core in the same transaction: `org.won` for a lead won,
    `org.moved` for any other move (binder/hooks.py)."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        _change(conn, get(conn, org_id), patch, by, owners, events)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, org_id)


def move(conn: sqlite3.Connection, org_id: int, status: str, updated_at: str, by: str, owners: Sequence[str],
         before: Optional[int] = None, after: Optional[int] = None, events: bool = False) -> Dict[str, Any]:
    """A card put down on the board: its stage and its place in one transaction. A new stage is a change like any
    other (`update`), with the conflict check, the history and the event. A new place in the same stage is not a change
    to the record, so it checks and writes none of those. `before` and `after` are the cards it was put between: see
    `_put_beside` for when one has gone. With neither left, a card in a new stage is at the top."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = get(conn, org_id)
        if status != current["status"]:
            _change(conn, current, {"updated_at": updated_at, "status": status}, by, owners, events)
        _put_beside(conn, org_id, before, after)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return get(conn, org_id)


def delete(conn: sqlite3.Connection, org_id: int) -> None:
    if conn.execute("DELETE FROM organisations WHERE id = ?", (org_id,)).rowcount == 0:
        raise NotFound("No organisation %d" % org_id)


def list_(conn: sqlite3.Connection, kind: Optional[str] = None, status: Optional[str] = None,
          owner: Optional[str] = None, tag: Optional[str] = None, q: Optional[str] = None,
          won: Optional[bool] = None, sort: Optional[str] = None) -> List[Dict[str, Any]]:
    """`won` keeps only records that were ever moved to `won` (true) or never were
    (false). The default order is newest won first with `won`, else last updated. `board` is the order people gave
    the cards of a column by hand, so it means something only among records of one kind and status."""
    where, args = [], []  # type: List[str], List[Any]
    if kind:
        where.append("o.kind = ?"); args.append(kind)
    if status:
        where.append("o.status = ?"); args.append(status)
    if owner:
        where.append("o.owner_email = ?"); args.append(owner.strip().lower())
    if tag:
        where.append("EXISTS (SELECT 1 FROM json_each(o.tags) WHERE value = ?)"); args.append(tag)
    if q:
        where.append("o.name LIKE ? ESCAPE '\\'"); args.append(like(q))
    if won is not None:
        where.append("%s %s NULL" % (WON_AT, "IS NOT" if won else "IS"))
    sort = sort or ("won" if won else "updated")
    order = {"updated": "o.updated_at DESC", "name": "o.name COLLATE NOCASE",
             "last_contact": "last_contact IS NULL, last_contact DESC",
             "value": "o.value_estimate IS NULL, o.value_estimate DESC",
             "board": BOARD_ORDER,
             "won": "won_at IS NULL, won_at DESC, o.name COLLATE NOCASE"}.get(sort, "o.updated_at DESC")
    sql = "SELECT %s FROM organisations o %s ORDER BY %s" % (
        COLUMNS, ("WHERE " + " AND ".join(where)) if where else "", order)
    return [_out(r) for r in conn.execute(sql, args)]


def status_history(conn: sqlite3.Connection, org_id: int) -> List[Dict[str, Any]]:
    get(conn, org_id)
    return [row(r) for r in conn.execute(
        "SELECT * FROM status_history WHERE org_id = ? ORDER BY at DESC, id DESC", (org_id,))]
