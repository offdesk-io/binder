"""Migration 025 gives every record a place on the board. Each column keeps the order it showed before, and nothing else
in the database changes; 026, which follows it, rewrites the org_* triggers and refills the index with the org
bodies as plain words, so those are compared by their words. UNDO takes it back to version 24."""

import sqlite3

import pytest

from binder.db import MIGRATIONS as REAL_MIGRATIONS, board_name_key, connect, migrate

DAY = "2026-11-%02dT10:00:00.000000+00:00"
# (name, kind, status, next step's due date, day last changed), out of order on purpose.
RECORDS = [
    ("Zinc", "lead", "lead", None, 1),
    ("éclair", "lead", "lead", None, 2),
    ("Eclair 2", "lead", "lead", None, 3),
    ("Acme-Two", "lead", "lead", None, 4),
    ("Acme Two", "lead", "lead", None, 5),
    ("acme two", "lead", "lead", None, 6),
    ("Acmé Two", "lead", "lead", None, 6),
    ("3M", "lead", "lead", "", 7),
    ("Yard", "lead", "lead", "2026-12-01", 8),
    ("Bolt", "lead", "lead", "2026-12-02", 9),
    ("Atlas", "lead", "lead", "2026-12-02", 10),
    ("Overdue", "lead", "lead", "2025-01-01", 11),
    ("Solo", "lead", "contacted", None, 12),
    ("Won One", "client", "active", None, 13),
    ("Pixel", "partner", "contacted", None, 14),
    ("Orbit", "partner", "contacted", None, 15),
    ("Rita", "referrer", "contacted", None, 16),
]
LEADS = ["Overdue", "Yard", "Atlas", "Bolt", "3M", "acme two", "Acmé Two", "Acme Two", "Acme-Two", "éclair",
         "Eclair 2", "Zinc"]

UNDO = """\
BEGIN IMMEDIATE;
DROP TRIGGER org_ai;
DROP TRIGGER org_au;
DROP TRIGGER org_ad;
ALTER TABLE organisations DROP COLUMN board_position;
CREATE TRIGGER org_ai AFTER INSERT ON organisations BEGIN
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.works_at,'') || ' ' || coalesce(new.sector,'') || ' ' ||
    new.tags || ' ' || coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
CREATE TRIGGER org_au AFTER UPDATE ON organisations BEGIN
  DELETE FROM search WHERE kind = 'org' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.works_at,'') || ' ' || coalesce(new.sector,'') || ' ' ||
    new.tags || ' ' || coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
CREATE TRIGGER org_ad AFTER DELETE ON organisations BEGIN
  DELETE FROM search WHERE org_id = old.id;
END;
DROP TRIGGER interaction_ai;
DROP TRIGGER interaction_au;
DROP TRIGGER interaction_ad;
CREATE TABLE interactions_undo (
  id             INTEGER PRIMARY KEY,
  org_id         INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('call','email','meeting','message','note')),
  happened_at    TEXT NOT NULL,
  summary        TEXT NOT NULL,
  next_step      TEXT,
  next_step_due  TEXT,
  author_email   TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  updated_by     TEXT NOT NULL
);
INSERT INTO interactions_undo (id, org_id, type, happened_at, summary, next_step, next_step_due, author_email,
                                created_at, updated_at, updated_by)
  SELECT id, org_id, type, happened_at, summary, next_step, next_step_due, author_email, created_at, updated_at,
         updated_by FROM interactions;
DROP TABLE interactions;
ALTER TABLE interactions_undo RENAME TO interactions;
CREATE INDEX interactions_org ON interactions(org_id, happened_at);
ALTER TABLE interactions ADD COLUMN channel TEXT;
CREATE TRIGGER interaction_ai AFTER INSERT ON interactions BEGIN
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('interaction', new.id, new.org_id,
    new.type || ' ' || substr(new.happened_at, 1, 10), new.summary || ' ' || coalesce(new.next_step,''));
END;
CREATE TRIGGER interaction_au AFTER UPDATE ON interactions BEGIN
  DELETE FROM search WHERE kind = 'interaction' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('interaction', new.id, new.org_id,
    new.type || ' ' || substr(new.happened_at, 1, 10), new.summary || ' ' || coalesce(new.next_step,''));
END;
CREATE TRIGGER interaction_ad AFTER DELETE ON interactions BEGIN
  DELETE FROM search WHERE kind = 'interaction' AND ref_id = old.id;
END;
PRAGMA user_version = 24;
COMMIT;
"""


def _v24(tmp_path, monkeypatch):
    mig = tmp_path / "migs24"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 24:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v24.db")
    conn = connect(path)
    migrate(conn, path)
    for n, (name, kind, status, due, day) in enumerate(RECORDS):
        conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,summary,next_step_due,created_at,updated_at,"
                     "updated_by) VALUES (?,?,?,?,'[\"red\"]','Makes things',?,?,?,'u')",
                     ("o%d" % n, name, kind, status, due, DAY % 1, DAY % day))
        conn.execute("INSERT INTO status_history(org_id,to_status,at,by_email) VALUES (last_insert_rowid(),?,?,'u')",
                     (status, DAY % 1))
    conn.execute("INSERT INTO contacts(org_id,name,email,is_primary,created_at,updated_at,updated_by)"
                 " VALUES (1,'Bo','bo@example.com',1,?,?,'u')", (DAY % 1, DAY % 1))
    conn.execute("INSERT INTO steps(org_id,type,text,due,created_at,updated_at,updated_by)"
                 " VALUES (9,'call','Ring',?,?,?,'u')", ("2026-12-01", DAY % 1, DAY % 1))
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,updated_by)"
                 " VALUES (1,'call',?,'Hi','u',?,?,'u')", (DAY % 2, DAY % 2, DAY % 2))
    conn.execute("UPDATE organisations SET location = 'Porto' WHERE id = 3")  # the index is no longer in id order
    return conn, path


def _all(conn):
    """The schema and every row of every table, the ones under the search index too, by rowid."""
    out = {"schema": [tuple(r) for r in conn.execute("SELECT type, name, sql FROM sqlite_master ORDER BY 1, 2")]}
    for (t,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall():
        if t == "search" or t.startswith("search_"):
            continue  # the index's own tables: 026 refills it, so its logical rows are compared below, by words
        out[t] = [dict(r) for r in conn.execute("SELECT * FROM %s ORDER BY 1" % t)]
    # 026 rewrites an org's body with its tags as plain words instead of the stored JSON (no sector in these
    # fixtures, whose key would become its label), so the bodies are compared by their words, JSON punctuation stripped
    out["search"] = [(r[0], r[1], r[2], r[3], tuple(w for w in (x.strip('[]",') for x in r[4].split()) if w))
                    for r in conn.execute("SELECT kind, ref_id, org_id, title, body FROM search ORDER BY 1, 2")]
    return out


def _column(conn, kind, status):
    return [r["name"] for r in conn.execute(
        "SELECT name FROM organisations WHERE kind = ? AND status = ? ORDER BY board_position", (kind, status))]


@pytest.fixture
def migrated(tmp_path, monkeypatch):
    conn, path = _v24(tmp_path, monkeypatch)
    before = _all(conn)
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    return conn, before


def test_each_column_keeps_the_order_it_showed(migrated):
    conn, _ = migrated
    assert _column(conn, "lead", "lead") == LEADS
    assert _column(conn, "lead", "contacted") == ["Solo"]
    assert _column(conn, "partner", "contacted") == ["Orbit", "Pixel"]
    assert _column(conn, "referrer", "contacted") == ["Rita"]


def test_nothing_but_the_place_changes(migrated):
    conn, before = migrated
    after = _all(conn)
    places = [r.pop("board_position") for r in after["organisations"]]
    assert min(places) == 1
    changed = {s[1] for s in set(after.pop("schema")) ^ set(before.pop("schema"))}
    # 026 rewrites the org_ai and org_au triggers (org_ad comes back identical) and refills the index; 027
    # rebuilds interactions, so its table SQL changes while its rows and the search index stay
    assert changed == {"organisations", "org_ai", "org_au", "interactions"}
    assert after == before


def test_the_search_index_follows_what_it_holds_and_nothing_else(migrated):
    conn, _ = migrated
    rowids = lambda: [r[0] for r in conn.execute("SELECT rowid FROM search WHERE kind = 'org' AND ref_id = 1")]
    was = rowids()
    conn.execute("UPDATE organisations SET board_position = 9, updated_at = ? WHERE id = 1", (DAY % 20,))
    assert rowids() == was
    for col in ("name", "summary", "works_at", "sector", "tags", "next_step", "website", "location", "phone"):
        conn.execute("UPDATE organisations SET %s = ? WHERE id = 1" % col, ("word" + col.replace("_", ""),))
        found = conn.execute("SELECT ref_id FROM search WHERE search MATCH ?", ("word" + col.replace("_", ""),)).fetchall()
        assert [r[0] for r in found] == [1], col


@pytest.mark.skipif(sqlite3.sqlite_version_info < (3, 35), reason="DROP COLUMN needs SQLite 3.35")
def test_undo_gives_back_the_database_as_it_was(migrated):
    conn, before = migrated
    conn.executescript(UNDO)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 24
    assert _all(conn) == before
    migrate(conn)  # and it can be migrated again
    assert _column(conn, "lead", "lead") == LEADS


def test_names_sort_as_a_browser_sorts_them():
    # What localeCompare gives with sensitivity 'base'. The pairs below tie there.
    ordered = ["(X)", "@home", "&Co", "20 Below", "3M", "A & B", "A&B", "Acme", "Acme Studio", "Acme-Studio", "Acme, Lda",
               "Acmes", "Äther", "Çelik", "Eclair 2", "Eclairs", "Œuvre", "Øre", "Zoë"]
    assert sorted(reversed(ordered), key=board_name_key) == ordered
    for a, b in (("ACME", "acmé"), ("Straße", "STRASSE"), ("L’Atelier", "L'atelier")):
        assert board_name_key(a) == board_name_key(b)
