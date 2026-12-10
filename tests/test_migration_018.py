"""Migration 018 takes "note" out of the step types: every note step becomes a message, the other steps and their
people stay as they were, and the index is back. A logged interaction keeps its "note"."""

import sqlite3

import pytest

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate

T = "2026-11-01T10:00:00.000000+00:00"


def _v17(tmp_path, monkeypatch):
    mig = tmp_path / "migs17"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 17:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v17.db")
    conn = connect(path)
    migrate(conn, path)
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by) "
                 "VALUES ('acme','Acme','lead','lead','[]',?,?,'bo@example.com')", (T, T))
    conn.execute("INSERT INTO contacts(org_id,name,created_at,updated_at,updated_by) VALUES (1,'Pat',?,?,'bo@example.com')", (T, T))
    for type_, text in (("note", "A"), ("email", "B"), ("call", "C")):
        conn.execute("INSERT INTO steps(org_id,type,text,due,created_at,updated_at,updated_by) VALUES (1,?,?,'2026-12-10',?,?,'bo@example.com')",
                     (type_, text, T, T))
    conn.execute("INSERT INTO step_contacts VALUES (1, 1)")
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,updated_by) "
                 "VALUES (1,'note',?,'Logged',?,?,?,?)", (T, "bo@example.com", T, T, "bo@example.com"))
    conn.commit()
    return path, conn


def test_note_steps_become_messages_and_everything_else_stays(tmp_path, monkeypatch):
    path, conn = _v17(tmp_path, monkeypatch)
    monkeypatch.undo()
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 18
    assert [tuple(r) for r in conn.execute("SELECT id, type, text, due FROM steps ORDER BY id")] == [
        (1, "message", "A", "2026-12-10"), (2, "email", "B", "2026-12-10"), (3, "call", "C", "2026-12-10")]
    assert [tuple(r) for r in conn.execute("SELECT step_id, contact_id FROM step_contacts")] == [(1, 1)]
    assert conn.execute("SELECT type FROM interactions").fetchone()[0] == "note"
    assert "steps_org" in {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}


def test_steps_refuse_a_note_and_default_to_a_message(tmp_path, monkeypatch):
    path, conn = _v17(tmp_path, monkeypatch)
    monkeypatch.undo()
    migrate(conn, path)
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO steps(org_id,type,text,created_at,updated_at,updated_by) VALUES (1,'note','x',?,?,'u')", (T, T))
    conn.execute("INSERT INTO steps(org_id,text,created_at,updated_at,updated_by) VALUES (1,'x',?,?,'u')", (T, T))
    assert conn.execute("SELECT type FROM steps ORDER BY id DESC LIMIT 1").fetchone()[0] == "message"
