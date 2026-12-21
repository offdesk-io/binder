"""Migration 023 adds a contact's preferred language. Every contact starts with none, and only pt, en and fr are accepted."""

import sqlite3

import pytest

from binder.db import connect, migrate

T = "2026-12-01T10:00:00.000000+00:00"


def _db(tmp_path):
    path = str(tmp_path / "t.db")
    conn = connect(path)
    migrate(conn, path)
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by)"
                 " VALUES ('acme','Acme','lead','lead','[]',?,?,'u')", (T, T))
    conn.execute("INSERT INTO contacts(org_id,name,is_primary,created_at,updated_at,updated_by) VALUES (1,'Bo',1,?,?,'u')", (T, T))
    return conn


def test_a_contact_starts_with_no_language_and_only_known_ones_are_accepted(tmp_path):
    conn = _db(tmp_path)
    assert conn.execute("SELECT preferred_language FROM contacts").fetchone()[0] is None
    for ok in ("pt", "en", "fr", None):
        conn.execute("UPDATE contacts SET preferred_language = ? WHERE id = 1", (ok,))
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("UPDATE contacts SET preferred_language = 'de' WHERE id = 1")


def test_the_search_triggers_survive(tmp_path):
    conn = _db(tmp_path)
    conn.execute("UPDATE contacts SET preferred_language = 'pt', name = 'Bo Renamed' WHERE id = 1")
    assert conn.execute("SELECT count(*) FROM search WHERE kind = 'contact' AND title LIKE 'Bo Renamed%'").fetchone()[0] == 1
