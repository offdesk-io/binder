"""Migration 016 adds the "message" type and a planned step's start time and length. A database at version 15 keeps
every row and its search index, accepts "message" on an interaction and a step, and every old step has no time."""

import sqlite3

import pytest

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate

T = "2026-11-01T10:00:00.000000+00:00"
TABLES = ("organisations", "contacts", "interactions", "interaction_contacts", "status_history")


def _plain(body):
    """026 rewrites an org's search body with its tags as plain words instead of the stored JSON (no sector in
    these fixtures, whose key would become its label), so bodies are compared by their words, JSON punctuation stripped."""
    return tuple(w for w in (x.strip('[]",') for x in body.split()) if w)


def _v15(tmp_path, monkeypatch):
    mig = tmp_path / "migs15"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 15:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v15.db")
    conn = connect(path)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 15
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,next_step,next_step_due,created_at,updated_at,"
                 "updated_by) VALUES ('acme','Acme','lead','lead','[]','Call Bo','2026-12-05',?,?,'u')", (T, T))
    conn.execute("INSERT INTO contacts(org_id,name,is_primary,created_at,updated_at,updated_by)"
                 " VALUES (1,'Bo',1,?,?,'u')", (T, T))
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,next_step,author_email,created_at,"
                 "updated_at,updated_by) VALUES (1,'call',?,'Talked','Call back','bo@example.com',?,?,'u')", (T, T, T))
    conn.execute("INSERT INTO interaction_contacts(interaction_id, contact_id) VALUES (1, 1)")
    conn.execute("INSERT INTO steps(org_id,type,text,due,created_at,updated_at,updated_by) VALUES (1,'meeting','Workshop',"
                 "'2026-12-05',?,?,'u')", (T, T))
    return conn, path


def _snapshot(conn):
    out = {t: [tuple(r) for r in conn.execute("SELECT * FROM %s ORDER BY 1" % t)] for t in TABLES}
    out["search"] = [(r[0], r[1], r[2], r[3], _plain(r[4])) for r in conn.execute(
        "SELECT kind, ref_id, org_id, title, body FROM search ORDER BY 1, 2")]
    return out


def test_a_v15_database_keeps_every_row_and_old_steps_have_no_time(tmp_path, monkeypatch):
    conn, path = _v15(tmp_path, monkeypatch)
    before = _snapshot(conn)
    old_steps = [tuple(r) for r in conn.execute("SELECT * FROM steps ORDER BY id")]
    assert len(old_steps) == 1
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 16
    after_all = _snapshot(conn)
    assert [r[:-1] for r in after_all.pop("contacts")] == before.pop("contacts")  # 023 adds preferred_language
    assert [r[:-1] for r in after_all.pop("interactions")] == before.pop("interactions")  # 024 adds channel
    assert [r[:-1] for r in after_all.pop("organisations")] == before.pop("organisations")  # 025 adds board_position
    assert after_all == before
    after = [tuple(r) for r in conn.execute("SELECT * FROM steps ORDER BY id")]
    assert [r[:8] for r in after] == old_steps
    assert [r[8:] for r in after] == [(None, None, None)]
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []


def test_message_is_accepted_and_other_types_still_checked(tmp_path, monkeypatch):
    conn, path = _v15(tmp_path, monkeypatch)
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO steps(org_id,type,text,created_at,updated_at,updated_by) VALUES (1,'message','x',?,?,'u')", (T, T))
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    conn.execute("INSERT INTO steps(org_id,type,text,created_at,updated_at,updated_by) VALUES (1,'message','x',?,?,'u')", (T, T))
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,"
                 "updated_by) VALUES (1,'message',?,'WhatsApp','bo@example.com',?,?,'u')", (T, T, T))
    for table in ("steps", "interactions"):
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("UPDATE %s SET type = 'fax'" % table)


def test_the_search_triggers_and_the_time_checks_survive(tmp_path, monkeypatch):
    conn, path = _v15(tmp_path, monkeypatch)
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,"
                 "updated_by) VALUES (1,'message',?,'Pinged on WhatsApp','bo@example.com',?,?,'u')", (T, T, T))
    assert conn.execute("SELECT count(*) FROM search WHERE kind = 'interaction' AND body LIKE '%WhatsApp%'").fetchone()[0] == 1
    conn.execute("UPDATE interactions SET summary = 'Pinged on LinkedIn' WHERE type = 'message'")
    assert conn.execute("SELECT count(*) FROM search WHERE kind = 'interaction' AND body LIKE '%WhatsApp%'").fetchone()[0] == 0
    conn.execute("DELETE FROM interactions WHERE type = 'message'")
    assert conn.execute("SELECT count(*) FROM search WHERE kind = 'interaction' AND body LIKE '%LinkedIn%'").fetchone()[0] == 0
    conn.execute("UPDATE steps SET due = '2026-12-05', start_time = '14:30', duration_minutes = 45")
    for bad in ("start_time = '2pm'", "start_time = NULL, duration_minutes = 30", "due = NULL"):
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("UPDATE steps SET %s" % bad)
