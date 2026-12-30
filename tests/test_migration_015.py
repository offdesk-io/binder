"""Migration 015 adds a contact's preferred channel. A database at version 14 keeps every row and its search index,
and every contact starts with no channel."""

import sqlite3

import pytest

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate

T = "2026-11-01T10:00:00.000000+00:00"
TABLES = ("organisations", "contacts", "interactions", "status_history")


def _plain(body):
    """026 rewrites an org's search body with its tags as plain words instead of the stored JSON (no sector in
    these fixtures, whose key would become its label), so bodies are compared by their words, JSON punctuation stripped."""
    return tuple(w for w in (x.strip('[]",') for x in body.split()) if w)


def _v14(tmp_path, monkeypatch):
    mig = tmp_path / "migs14"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 14:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v14.db")
    conn = connect(path)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 14
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by)"
                 " VALUES ('acme','Acme','lead','lead','[]',?,?,'u')", (T, T))
    conn.execute("INSERT INTO contacts(org_id,name,role,email,is_primary,created_at,updated_at,updated_by)"
                 " VALUES (1,'Bo','Founder','bo@example.com',1,?,?,'u')", (T, T))
    return conn, path


def _snapshot(conn):
    out = {t: [tuple(r) for r in conn.execute("SELECT * FROM %s ORDER BY 1" % t)] for t in TABLES}
    out["search"] = [(r[0], r[1], r[2], r[3], _plain(r[4])) for r in conn.execute(
        "SELECT kind, ref_id, org_id, title, body FROM search ORDER BY 1, 2")]
    return out


def test_a_v14_database_keeps_every_row_and_contacts_start_with_no_channel(tmp_path, monkeypatch):
    conn, path = _v14(tmp_path, monkeypatch)
    before = _snapshot(conn)
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 15
    after = _snapshot(conn)
    assert [r[:-2] for r in after["contacts"]] == before["contacts"]  # 023 adds preferred_language after it
    assert [r[-2] for r in after["contacts"]] == [None]
    assert [r[:-1] for r in after["organisations"]] == before["organisations"]  # 025 adds board_position
    for t in ("interactions", "status_history", "search"):
        assert after[t] == before[t]
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []


def test_the_search_triggers_survive_and_the_column_is_checked(tmp_path, monkeypatch):
    conn, path = _v14(tmp_path, monkeypatch)
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    conn.execute("UPDATE contacts SET preferred_channel = 'whatsapp', name = 'Bo Renamed' WHERE id = 1")
    assert conn.execute("SELECT count(*) FROM search WHERE kind = 'contact' AND title LIKE 'Bo Renamed%'").fetchone()[0] == 1
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("UPDATE contacts SET preferred_channel = 'fax' WHERE id = 1")
