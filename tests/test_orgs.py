from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate
from tests.conftest import TEAM


def test_post_without_x_binder_is_403(make_client):
    r = make_client().post("/api/orgs", json={"name": "X"}, headers=TEAM)
    assert r.status_code == 403


def test_create_lead_defaults(client):
    r = client.post("/api/orgs", json={"name": "Acme Studio", "tags": ["design"]})
    assert r.status_code == 201
    o = r.json()
    assert o["slug"] == "acme-studio"
    assert o["kind"] == "lead" and o["status"] == "lead"
    assert o["tags"] == ["design"]
    assert o["owner_email"] == "ana@example.com"
    assert o["updated_by"] == "ana@example.com"


def test_create_with_a_status_starts_there_and_records_it_in_history(client):
    o = client.post("/api/orgs", json={"name": "Acme", "status": "in_conversation"}).json()
    assert o["kind"] == "lead" and o["status"] == "in_conversation"
    history = client.get("/api/orgs/%d/status-history" % o["id"]).json()
    assert [(h["from_status"], h["to_status"]) for h in history] == [(None, "in_conversation")]
    p = client.post("/api/orgs", json={"name": "Pixel", "kind": "partner", "status": "terms_sent"}).json()
    assert p["status"] == "terms_sent"


def test_create_with_a_status_the_kind_does_not_have_is_refused_and_writes_nothing(client):
    before = client.get("/api/orgs").json()
    for body in ({"kind": "lead", "status": "active"}, {"kind": "partner", "status": "in_conversation"},
                 {"kind": "lead", "status": "won"}, {"kind": "lead", "status": "nonsense"}):
        r = client.post("/api/orgs", json=dict(body, name="Nope"))
        assert r.status_code == 422, (body, r.text)
    assert client.get("/api/orgs").json() == before


def test_slug_is_unique(client):
    client.post("/api/orgs", json={"name": "Acme"})
    assert client.post("/api/orgs", json={"name": "Acme"}).json()["slug"] == "acme-2"


def test_slug_strips_accents(client):
    assert client.post("/api/orgs", json={"name": "Café Açores"}).json()["slug"] == "cafe-acores"


def test_get_by_id_and_slug(client, org):
    assert client.get("/api/orgs/%d" % org["id"]).json()["name"] == "Acme Studio"
    assert client.get("/api/orgs/by-slug/acme-studio").json()["id"] == org["id"]


def test_get_missing_is_404(client):
    assert client.get("/api/orgs/999").status_code == 404


def test_patch_fields(client, org):
    r = client.patch("/api/orgs/%d" % org["id"], json={
        "updated_at": org["updated_at"], "website": "https://acme.example", "next_step": "Call Rui"})
    assert r.status_code == 200
    assert r.json()["website"] == "https://acme.example"


def test_stale_patch_is_409_with_current(client, org):
    client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "summary": "Retail"})
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "summary": "Food"})
    assert r.status_code == 409
    assert r.json()["current"]["summary"] == "Retail"


def test_list_filters(client):
    client.post("/api/orgs", json={"name": "A", "tags": ["x"]})
    b = client.post("/api/orgs", json={"name": "B", "kind": "client"}).json()
    assert [o["name"] for o in client.get("/api/orgs?kind=client").json()] == ["B"]
    assert [o["name"] for o in client.get("/api/orgs?tag=x").json()] == ["A"]
    assert [o["name"] for o in client.get("/api/orgs?status=active").json()] == ["B"]
    assert b["status"] == "active"


def test_list_name_query(client):
    client.post("/api/orgs", json={"name": "Northwind"})
    client.post("/api/orgs", json={"name": "Acme"})
    assert [o["name"] for o in client.get("/api/orgs?q=north").json()] == ["Northwind"]


def test_delete(client, org):
    assert client.delete("/api/orgs/%d" % org["id"]).status_code == 204
    assert client.get("/api/orgs/%d" % org["id"]).status_code == 404


def test_patch_name_null_is_422(client, org):
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "name": None})
    assert r.status_code == 422


def test_integrity_error_backstop_hides_internals_and_logs_them(make_client, caplog):
    import logging
    import sqlite3
    c = make_client()

    @c.app.get("/boom-secret")
    def boom_secret():
        raise sqlite3.IntegrityError("NOT NULL constraint failed: organisations.name")

    @c.app.get("/boom-dup")
    def boom_dup():
        raise sqlite3.IntegrityError("UNIQUE constraint failed: organisations.slug")

    with caplog.at_level(logging.WARNING, logger="binder"):
        r = c.get("/boom-secret")
        d = c.get("/boom-dup")
    assert (r.status_code, r.json()) == (422, {"detail": "That breaks a rule on this record"})
    assert (d.status_code, d.json()) == (409, {"detail": "That conflicts with an existing record"})
    assert "organisations.name" in caplog.text and "organisations.slug" in caplog.text


def test_integrity_error_backstop_is_422_and_unique_is_409(make_client):
    import sqlite3
    c = make_client()

    @c.app.get("/boom-check")
    def boom_check():
        raise sqlite3.IntegrityError("NOT NULL constraint failed: organisations.name")

    @c.app.get("/boom-unique")
    def boom_unique():
        raise sqlite3.IntegrityError("UNIQUE constraint failed: organisations.slug")

    assert c.get("/boom-check").status_code == 422
    assert c.get("/boom-unique").status_code == 409


def test_create_failure_leaves_no_open_transaction(tmp_path):
    import pytest
    from binder.db import connect, migrate
    from binder.repo import orgs as repo
    path = str(tmp_path / "x.db")
    conn = connect(path)
    migrate(conn, path)
    with pytest.raises(KeyError):
        repo.create(conn, {"tags": []}, "ana@example.com", [])  # no name
    assert not conn.in_transaction


def test_next_step_due_must_be_an_iso_date(client, org):
    assert client.post("/api/orgs", json={"name": "Z", "next_step_due": "next tuesday"}).status_code == 422
    assert client.post("/api/orgs", json={"name": "Z", "next_step_due": "2026-11-20"}).status_code == 201
    base = {"updated_at": org["updated_at"]}
    assert client.patch("/api/orgs/%d" % org["id"], json=dict(base, next_step_due="soon")).status_code == 422
    o = client.patch("/api/orgs/%d" % org["id"], json=dict(base, next_step_due="2026-11-20")).json()
    o = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": o["updated_at"], "next_step_due": None}).json()
    assert o["next_step_due"] is None


def test_name_query_treats_wildcards_literally(client):
    client.post("/api/orgs", json={"name": "Acme"})
    client.post("/api/orgs", json={"name": "100% Pure"})
    client.post("/api/orgs", json={"name": "A_B"})
    assert [o["name"] for o in client.get("/api/orgs", params={"q": "%"}).json()] == ["100% Pure"]
    assert [o["name"] for o in client.get("/api/orgs", params={"q": "_"}).json()] == ["A_B"]
    assert client.get("/api/orgs", params={"q": "\\"}).json() == []


def test_owner_email_is_lowercased(client, org):
    o = client.post("/api/orgs", json={"name": "Own", "owner_email": "Rui@Example.COM"}).json()
    assert o["owner_email"] == "rui@example.com"
    p = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "owner_email": "Ines@Example.com"}).json()
    assert p["owner_email"] == "ines@example.com"
    assert [x["name"] for x in client.get("/api/orgs", params={"owner": "RUI@example.com"}).json()] == ["Own"]


def test_value_estimate_must_be_finite_and_not_negative(client):
    assert client.post("/api/orgs", json={"name": "V", "value_estimate": -1}).status_code == 422
    r = client.post("/api/orgs", content='{"name": "V", "value_estimate": NaN}',
                    headers={"content-type": "application/json"})
    assert r.status_code == 422
    assert client.post("/api/orgs", json={"name": "V", "value_estimate": 0}).status_code == 201


def test_unknown_sort_is_422(client):
    assert client.get("/api/orgs?sort=bogus").status_code == 422
    assert client.get("/api/orgs?sort=name").status_code == 200


def test_website_must_be_http_or_bare(client, org):
    assert client.post("/api/orgs", json={"name": "A", "website": "javascript:alert(1)"}).status_code == 422
    assert client.post("/api/orgs", json={"name": "B", "website": "https://example.com"}).status_code == 201
    assert client.post("/api/orgs", json={"name": "C", "website": "example.com"}).status_code == 201
    assert client.post("/api/orgs", json={"name": "D", "website": "localhost:3000"}).status_code == 201
    bad = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "website": "data:text/html,x"})
    assert bad.status_code == 422
    ok = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "website": None})
    assert ok.status_code == 200


# Phone


def test_phone_is_null_by_default(client, org):
    assert org["phone"] is None
    assert client.get("/api/orgs/%d" % org["id"]).json()["phone"] is None


def test_create_with_phone(client):
    r = client.post("/api/orgs", json={"name": "Ring Co", "phone": "+351 912 345 678"})
    assert r.status_code == 201
    assert r.json()["phone"] == "+351 912 345 678"
    assert client.get("/api/orgs/by-slug/ring-co").json()["phone"] == "+351 912 345 678"


def test_patch_and_clear_phone(client, org):
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "phone": "210 000 000"})
    assert r.status_code == 200 and r.json()["phone"] == "210 000 000"
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": r.json()["updated_at"], "phone": None})
    assert r.status_code == 200 and r.json()["phone"] is None


def test_empty_phone_is_stored_as_null(client, org):
    assert client.post("/api/orgs", json={"name": "Blank", "phone": ""}).json()["phone"] is None
    o = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "phone": "210"}).json()
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": o["updated_at"], "phone": "  "})
    assert r.status_code == 200 and r.json()["phone"] is None


def test_phone_too_long_is_422(client, org):
    assert client.post("/api/orgs", json={"name": "A", "phone": "1" * 51}).status_code == 422
    assert client.post("/api/orgs", json={"name": "B", "phone": "1" * 50}).status_code == 201
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "phone": "1" * 51})
    assert r.status_code == 422


def test_a_referrer_keeps_its_own_phone_apart_from_the_record(client):
    r = client.post("/api/orgs", json={"name": "Rita Example", "kind": "referrer", "phone": "210 111 111",
                                       "person": {"phone": "912 222 222"}})
    assert r.status_code == 201
    assert (r.json()["phone"], r.json()["person"]["phone"]) == ("210 111 111", "912 222 222")


def test_search_finds_phone(client, org):
    client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "phone": "912345678"})
    assert [h["id"] for h in client.get("/api/search?q=912345678").json()] == [org["id"]]


def test_migration_012_adds_phone_to_a_populated_database(tmp_path, monkeypatch):
    path = str(tmp_path / "l.db")
    conn = connect(path)
    mig = tmp_path / "migs11"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 11:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    migrate(conn, path)
    for i in range(3):
        conn.execute("INSERT INTO organisations(slug,name,kind,status,location,created_at,updated_at,updated_by)"
                     " VALUES (?,?,'lead','lead','Braga','t','t','u')", ("o%d" % i, "Org %d" % i))
    conn.execute("INSERT INTO contacts(org_id,name,phone,created_at,updated_at,updated_by)"
                 " VALUES (1,'Bo','912','t','t','u')")

    monkeypatch.setattr("binder.db.MIGRATIONS", REAL_MIGRATIONS)
    migrate(conn, path)

    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 12
    assert [r[0] for r in conn.execute("SELECT phone FROM organisations ORDER BY id")] == [None, None, None]
    assert conn.execute("SELECT phone FROM contacts").fetchone()[0] == "912"
    # Existing rows are still found, and the recreated triggers index a phone written later.
    assert conn.execute("SELECT count(*) FROM search WHERE kind = 'org'").fetchone()[0] == 3
    assert conn.execute("SELECT count(*) FROM search WHERE search MATCH 'braga'").fetchone()[0] == 3
    conn.execute("UPDATE organisations SET phone = '210999' WHERE id = 2")
    assert conn.execute("SELECT ref_id FROM search WHERE search MATCH '210999'").fetchone()[0] == 2
    triggers = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='organisations'")}
    assert triggers == {"org_ai", "org_au", "org_ad"}


def _repo_conn(tmp_path):
    from binder.db import connect, migrate
    path = str(tmp_path / "x.db")
    conn = connect(path)
    migrate(conn, path)
    return conn


def test_repo_refuses_a_handler_off_the_team_on_create_and_update(tmp_path):
    import pytest
    from binder.errors import Invalid
    from binder.repo import orgs as repo
    conn = _repo_conn(tmp_path)
    team = ["ana@example.com"]
    with pytest.raises(Invalid):
        repo.create(conn, {"name": "A", "owner_email": "joao.martins@example.com"}, "ana@example.com", team)
    o = repo.create(conn, {"name": "A"}, "ana@example.com", team)
    assert o["owner_email"] == "ana@example.com"
    with pytest.raises(Invalid):
        repo.update(conn, o["id"], {"owner_email": "joao.martins@example.com", "updated_at": o["updated_at"]},
                    "ana@example.com", team)


def test_repo_defaults_to_nobody_when_the_creator_is_off_the_team(tmp_path):
    from binder.repo import orgs as repo
    conn = _repo_conn(tmp_path)
    assert repo.create(conn, {"name": "B"}, "import@local", ["ana@example.com"])["owner_email"] is None
