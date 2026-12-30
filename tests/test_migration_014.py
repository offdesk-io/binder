"""Migration 014 adds planned steps. A database at version 13 keeps every row, and each record's next step and due
date become its one planned step, a note, with the record itself unchanged."""

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate
from binder.repo import orgs

T = "2026-11-01T10:00:00.000000+00:00"
TABLES = ("organisations", "contacts", "interactions", "status_history")


def _plain(body):
    """026 rewrites an org's search body with its tags as plain words instead of the stored JSON (no sector in
    these fixtures, whose key would become its label), so bodies are compared by their words, JSON punctuation stripped."""
    return tuple(w for w in (x.strip('[]",') for x in body.split()) if w)


def _v13(tmp_path, monkeypatch):
    mig = tmp_path / "migs13"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 13:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v13.db")
    conn = connect(path)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 13
    rows = [("acme", "Acme", "Send the proposal", "2026-12-05"),  # both
            ("beta", "Beta", "Ask for a referral", None),        # words only
            ("gamma", "Gamma", None, "2026-12-09"),              # a date only
            ("delta", "Delta", "   ", None),                     # blank: no step
            ("epsilon", "Epsilon", None, None)]                  # none
    for slug, name, step, due in rows:
        conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,next_step,next_step_due,created_at,"
                     "updated_at,updated_by) VALUES (?,?,'lead','lead','[]',?,?,?,?,'bo@example.com')",
                     (slug, name, step, due, T, T))
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,next_step,author_email,created_at,"
                 "updated_at,updated_by) VALUES (1,'call',?,'Talked','Call back','bo@example.com',?,?,'u')", (T, T, T))
    return conn, path


def _snapshot(conn):
    out = {t: [tuple(r) for r in conn.execute("SELECT * FROM %s ORDER BY 1" % t)] for t in TABLES}
    out["search"] = [(r[0], r[1], r[2], r[3], _plain(r[4])) for r in conn.execute(
        "SELECT kind, ref_id, org_id, title, body FROM search ORDER BY 1, 2")]
    return out


def test_a_v13_database_keeps_every_row_and_gets_one_step_per_next_step(tmp_path, monkeypatch):
    conn, path = _v13(tmp_path, monkeypatch)
    before = _snapshot(conn)
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 14
    after = _snapshot(conn)
    assert [r[:-1] for r in after.pop("interactions")] == before.pop("interactions")  # 024 adds channel
    assert [r[:-1] for r in after.pop("organisations")] == before.pop("organisations")  # 025 adds board_position
    assert after == before
    steps = [tuple(r) for r in conn.execute(
        "SELECT o.slug, s.type, s.text, s.due, s.created_at, s.updated_by FROM steps s "
        "JOIN organisations o ON o.id = s.org_id ORDER BY s.id")]
    # 014 made them notes, and 018 (applied in the same run) turns every note step into a message.
    assert steps == [("acme", "message", "Send the proposal", "2026-12-05", T, "bo@example.com"),
                     ("beta", "message", "Ask for a referral", None, T, "bo@example.com"),
                     ("gamma", "message", "", "2026-12-09", T, "bo@example.com")]
    # The record reads as before, with its step listed.
    acme = orgs.get_by_slug(conn, "acme")
    assert (acme["next_step"], acme["next_step_due"], acme["updated_at"]) == ("Send the proposal", "2026-12-05", T)
    assert [s["text"] for s in acme["steps"]] == ["Send the proposal"]
    assert orgs.get_by_slug(conn, "epsilon")["steps"] == []


def test_mark_done_works_on_a_migrated_step(tmp_path, monkeypatch):
    from binder.repo import interactions

    conn, path = _v13(tmp_path, monkeypatch)
    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)
    o = interactions.next_step_done(conn, 1, T, "ana@example.com")
    assert (o["next_step"], o["next_step_due"], o["steps"]) == (None, None, [])
    assert conn.execute("SELECT type, summary FROM interactions ORDER BY id DESC LIMIT 1").fetchone()[:] == (
        "message", "Send the proposal")


def test_a_failed_014_leaves_the_v13_database_as_it_was(tmp_path, monkeypatch):
    conn, path = _v13(tmp_path, monkeypatch)
    before = _snapshot(conn)
    mig = tmp_path / "migs13"
    (mig / "014_steps.sql").write_text((REAL_MIGRATIONS / "014_steps.sql").read_text() + "\nSELECT no_such_function();")
    try:
        migrate(conn, path)
    except Exception:
        pass
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 13
    assert conn.execute("SELECT name FROM sqlite_master WHERE name = 'steps'").fetchone() is None
    assert _snapshot(conn) == before
