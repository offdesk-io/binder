"""Migration 019 shortens upcoming 60-minute steps to 30 and moves their updated_at, the stamp the calendar feeds send.
Past steps, other lengths and untimed steps stay as they were."""

import datetime

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate

T = "2026-11-01T10:00:00.000000+00:00"


def _v18(tmp_path, monkeypatch):
    mig = tmp_path / "migs18"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 18:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v18.db")
    conn = connect(path)
    migrate(conn, path)
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by) "
                 "VALUES ('acme','Acme','lead','lead','[]',?,?,'bo@example.com')", (T, T))
    for due, start, minutes in (("2026-12-14", "09:00", 60), ("2026-12-20", "10:00", 60), ("2026-12-13", "09:00", 60),
                                ("2026-12-20", "11:00", 45), ("2026-12-20", "12:00", 90), ("2026-12-20", None, None)):
        conn.execute("INSERT INTO steps(org_id,due,start_time,duration_minutes,created_at,updated_at,updated_by) "
                     "VALUES (1,?,?,?,?,?,'bo@example.com')", (due, start, minutes, T, T))
    return path, conn


def test_only_upcoming_hour_long_steps_are_shortened_and_restamped(tmp_path, monkeypatch):
    path, conn = _v18(tmp_path, monkeypatch)
    monkeypatch.undo()
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 19
    rows = [tuple(r) for r in conn.execute("SELECT id, duration_minutes, updated_at FROM steps ORDER BY id")]
    assert [r[1] for r in rows] == [30, 30, 60, 45, 90, None]
    assert [r[2] for r in rows[2:]] == [T] * 4
    for _, _, stamp in rows[:2]:
        assert len(stamp) == len(T)
        assert datetime.datetime.fromisoformat(stamp) > datetime.datetime.fromisoformat(T)
