"""A referrer is a person and every other kind a company: migration 013 merges
description into summary (or, for a referrer, moves it to works_at), works_at
is a referrer's only, a record never crosses between person and company, and a
referrer takes no value."""

import pytest

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate


def _new(client, name, **body):
    r = client.post("/api/orgs", json=dict(body, name=name))
    assert r.status_code == 201, r.text
    return r.json()


def _patch(client, o, **body):
    return client.patch("/api/orgs/%d" % o["id"], json=dict(body, updated_at=o["updated_at"]))


# Migration 013


def _v12(tmp_path, monkeypatch):
    mig = tmp_path / "migs12"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 12:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v12.db")
    conn = connect(path)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 12
    return conn, path


ROWS = [
    # slug, kind, description, summary
    ("only-description", "lead", "Makes kilns", None),
    ("only-summary", "client", None, "Signed in May"),
    ("both", "partner", "Makes kilns", "Signed in May"),
    ("equal", "lead", "Makes kilns", "Makes kilns"),
    ("equal-but-spaces", "lead", "Makes kilns ", "Makes kilns"),
    ("blank-description", "lead", "  ", "Signed in May"),
    ("blank-summary", "lead", "Makes kilns", ""),
    ("neither", "lead", None, None),
    ("referrer", "referrer", "Project manager at Example Co", "Met at a fair"),
    ("referrer-blank", "referrer", " ", None),
]


def test_migration_013_merges_description_into_summary(tmp_path, monkeypatch):
    conn, path = _v12(tmp_path, monkeypatch)
    for i, (slug, kind, description, summary) in enumerate(ROWS):
        conn.execute("INSERT INTO organisations(slug,name,kind,status,description,summary,value_estimate,"
                     "created_at,updated_at,updated_by) VALUES (?,?,?,'identified',?,?,?,'t','t','u')",
                     (slug, "Org %d" % i, kind, description, summary, 500 if kind == "referrer" else None))
    conn.execute("INSERT INTO contacts(org_id,name,is_primary,created_at,updated_at,updated_by)"
                 " VALUES (9,'Rita Example',1,'t','t','u')")
    conn.execute("UPDATE organisations SET person_contact_id = 1, introduced_by_id = NULL WHERE slug = 'referrer'")
    conn.execute("UPDATE organisations SET introduced_by_id = 9 WHERE slug = 'only-description'")

    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)

    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 13
    columns = [r[1] for r in conn.execute("PRAGMA table_info(organisations)")]
    assert "description" not in columns and "works_at" in columns
    got = {r["slug"]: (r["summary"], r["works_at"]) for r in conn.execute("SELECT * FROM organisations")}
    assert got == {
        "only-description": ("Makes kilns", None),
        "only-summary": ("Signed in May", None),
        "both": ("Makes kilns\n\nSigned in May", None),
        "equal": ("Makes kilns", None),
        "equal-but-spaces": ("Makes kilns", None),
        "blank-description": ("Signed in May", None),
        "blank-summary": ("Makes kilns", None),
        "neither": (None, None),
        "referrer": ("Met at a fair", "Project manager at Example Co"),
        "referrer-blank": (None, None),
    }
    # Everything else is kept: links, the tracked contact, a referrer's stored value.
    ref = conn.execute("SELECT * FROM organisations WHERE slug = 'referrer'").fetchone()
    assert (ref["person_contact_id"], ref["value_estimate"]) == (1, 500)
    assert conn.execute("SELECT introduced_by_id FROM organisations WHERE slug = 'only-description'").fetchone()[0] == 9
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    # The kind CHECK is back, and so are the triggers, indexing summary and works_at and no longer description.
    with pytest.raises(Exception):
        conn.execute("UPDATE organisations SET kind = 'other' WHERE id = 1")
    triggers = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='organisations'")}
    assert triggers == {"org_ai", "org_au", "org_ad"}
    match = lambda q: [r[0] for r in conn.execute(
        "SELECT ref_id FROM search WHERE kind = 'org' AND search MATCH ? ORDER BY ref_id", (q,))]
    assert match("kilns") == [1, 3, 4, 5, 7]
    assert match("fair") == match("project") == [9]
    conn.execute("UPDATE organisations SET works_at = 'Glazes Ltd' WHERE id = 9")
    assert match("project") == [] and match("glazes") == [9]
    conn.execute("DELETE FROM organisations WHERE id = 9")
    assert match("glazes") == []


# works_at


def test_a_referrer_has_works_at(client):
    ref = _new(client, "Rita Example", kind="referrer", works_at="Example Co")
    assert ref["works_at"] == "Example Co" and "description" not in ref
    r = _patch(client, ref, works_at="Other Co")
    assert r.status_code == 200 and r.json()["works_at"] == "Other Co"
    assert [h["org_name"] for h in client.get("/api/search?q=other").json()] == ["Rita Example"]
    r = _patch(client, r.json(), works_at="  ")
    assert r.status_code == 200 and r.json()["works_at"] is None


@pytest.mark.parametrize("kind", ["lead", "client", "partner"])
def test_only_a_referrer_has_works_at(client, kind):
    r = client.post("/api/orgs", json={"name": "Acme", "kind": kind, "works_at": "Example Co"})
    assert r.status_code == 422 and "Only a referrer" in r.json()["detail"]
    o = _new(client, "Acme", kind=kind)
    assert o["works_at"] is None
    r = _patch(client, o, works_at="Example Co")
    assert r.status_code == 422 and "Only a referrer" in r.json()["detail"]
    assert _patch(client, o, works_at=None).status_code == 200


def test_description_is_gone_from_the_api(client):
    assert client.post("/api/orgs", json={"name": "Acme", "description": "Makes kilns"}).status_code == 422
    o = _new(client, "Acme")
    assert "description" not in o
    assert _patch(client, o, description="Makes kilns").status_code == 422


# The person/company line


@pytest.mark.parametrize("to", ["lead", "client", "partner"])
def test_a_referrer_cannot_become_a_company(client, to):
    ref = _new(client, "Rita Example", kind="referrer")
    r = _patch(client, ref, kind=to)
    assert r.status_code == 422
    assert r.json()["detail"].startswith("A referrer cannot become a %s: a referrer is a person" % to)
    after = client.get("/api/orgs/%d" % ref["id"]).json()
    assert (after["kind"], after["updated_at"]) == ("referrer", ref["updated_at"])


@pytest.mark.parametrize("frm", ["lead", "client", "partner"])
def test_a_company_cannot_become_a_referrer(client, frm):
    o = _new(client, "Acme", kind=frm, website="acme.example")
    r = _patch(client, o, kind="referrer")
    assert r.status_code == 422
    assert r.json()["detail"].startswith("A %s cannot become a referrer" % frm)
    after = client.get("/api/orgs/%d" % o["id"]).json()
    assert (after["kind"], after["website"], after["person"]) == (frm, "acme.example", None)
    assert client.get("/api/orgs/%d/contacts" % o["id"]).json() == []


@pytest.mark.parametrize("frm,to", [("lead", "client"), ("lead", "partner"), ("client", "lead"),
                                    ("client", "partner"), ("partner", "lead"), ("partner", "client")])
def test_companies_still_move_among_themselves(client, frm, to):
    o = _new(client, "Acme", kind=frm)
    r = _patch(client, o, kind=to)
    assert r.status_code == 200 and r.json()["kind"] == to


def test_the_same_kind_sent_again_is_no_change(client):
    ref = _new(client, "Rita Example", kind="referrer")
    assert _patch(client, ref, kind="referrer", summary="x").status_code == 200


# Value on a referrer


def test_a_referrer_takes_no_value(client):
    r = client.post("/api/orgs", json={"name": "Rita Example", "kind": "referrer", "value_estimate": 100})
    assert r.status_code == 422 and "no value" in r.json()["detail"]
    ref = _new(client, "Rita Example", kind="referrer", value_estimate=None)
    r = _patch(client, ref, value_estimate=100)
    assert r.status_code == 422 and "no value" in r.json()["detail"]
    assert _patch(client, ref, value_estimate=None).status_code == 200


def test_a_stored_value_on_a_referrer_is_left_alone(client):
    ref = _new(client, "Rita Example", kind="referrer")
    connect(client.app.state.settings.db_path).execute(
        "UPDATE organisations SET value_estimate = 500 WHERE id = ?", (ref["id"],))
    ref = client.get("/api/orgs/%d" % ref["id"]).json()
    r = _patch(client, ref, summary="Still sends work")
    assert r.status_code == 200 and r.json()["value_estimate"] == 500


@pytest.mark.parametrize("kind", ["lead", "client", "partner"])
def test_other_kinds_keep_their_value(client, kind):
    assert _new(client, "Acme", kind=kind, value_estimate=1200)["value_estimate"] == 1200
