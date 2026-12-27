"""Migration 024 adds the channel of a step and of a logged interaction. A database at version 23 keeps every row, and
each starts with no channel."""

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate

T = "2026-11-01T10:00:00.000000+00:00"
TABLES = ("organisations", "contacts", "steps", "step_contacts", "interactions", "interaction_contacts")


def _v23(tmp_path, monkeypatch):
    mig = tmp_path / "migs23"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 23:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v23.db")
    conn = connect(path)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 23
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by)"
                 " VALUES ('acme','Acme','lead','lead','[]',?,?,'u')", (T, T))
    conn.execute("INSERT INTO contacts(org_id,name,email,is_primary,created_at,updated_at,updated_by)"
                 " VALUES (1,'Bo','bo@example.com',1,?,?,'u')", (T, T))
    for type_ in ("call", "meeting"):
        conn.execute("INSERT INTO steps(org_id,type,text,created_at,updated_at,updated_by) VALUES (1,?,'x',?,?,'u')",
                     (type_, T, T))
    conn.execute("INSERT INTO step_contacts VALUES (1, 1)")
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,updated_by)"
                 " VALUES (1,'call',?,'Hi','u',?,?,'u')", (T, T, T))
    conn.execute("INSERT INTO interaction_contacts VALUES (1, 1)")
    return conn, path


def _rows(conn, table):
    return [dict(r) for r in conn.execute("SELECT * FROM %s ORDER BY 1, 2" % table)]


def test_a_v23_database_keeps_every_row_with_no_channel(tmp_path, monkeypatch):
    conn, path = _v23(tmp_path, monkeypatch)
    before = {t: _rows(conn, t) for t in TABLES}
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 24
    for t in TABLES:
        after = _rows(conn, t)
        if t in ("steps", "interactions"):
            assert [r.pop("channel") for r in after] == [None] * len(before[t])
        if t == "organisations":
            assert [r.pop("board_position") for r in after] == [1]  # 025 adds it
        assert after == before[t]
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
