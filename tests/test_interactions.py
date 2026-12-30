def contact(client, org, name):
    return client.post("/api/orgs/%d/contacts" % org["id"], json={"name": name}).json()


def log(client, org, **kw):
    kw.setdefault("type", "call")
    kw.setdefault("summary", "Intro call")
    r = client.post("/api/orgs/%d/interactions" % org["id"], json=kw)
    assert r.status_code == 201, r.text
    return r.json()


def test_log_with_contacts(client, org):
    rui = contact(client, org, "Rui")
    i = log(client, org, contact_ids=[rui["id"]], happened_at="2026-11-01T10:00:00+00:00", next_step="Send deck")
    assert i["contact_ids"] == [rui["id"]]
    assert i["author_email"] == "ana@example.com"
    assert client.get("/api/orgs/%d" % org["id"]).json()["last_contact"] == "2026-11-01T10:00:00.000000+00:00"


def test_happened_at_defaults_to_now(client, org):
    i = log(client, org)
    assert i["happened_at"] == i["created_at"]


def test_contact_from_other_org_is_422(client, org):
    other = client.post("/api/orgs", json={"name": "Other"}).json()
    stranger = contact(client, other, "Zé")
    r = client.post("/api/orgs/%d/interactions" % org["id"],
                    json={"type": "call", "summary": "x", "contact_ids": [stranger["id"]]})
    assert r.status_code == 422


def test_bad_type_is_422(client, org):
    r = client.post("/api/orgs/%d/interactions" % org["id"], json={"type": "fax", "summary": "x"})
    assert r.status_code == 422


def test_patch_contacts_and_conflict(client, org):
    rui, ines = contact(client, org, "Rui"), contact(client, org, "Inês")
    i = log(client, org, contact_ids=[rui["id"]])
    j = client.patch("/api/interactions/%d" % i["id"], json={"updated_at": i["updated_at"], "contact_ids": [ines["id"]]}).json()
    assert j["contact_ids"] == [ines["id"]]
    r = client.patch("/api/interactions/%d" % i["id"], json={"updated_at": i["updated_at"], "summary": "y"})
    assert r.status_code == 409


def test_contact_interactions(client, org):
    rui = contact(client, org, "Rui")
    log(client, org, contact_ids=[rui["id"]], summary="With Rui")
    log(client, org, summary="Without")
    assert [i["summary"] for i in client.get("/api/contacts/%d/interactions" % rui["id"]).json()] == ["With Rui"]


def test_timeline_mixes_interactions_and_status(client, org):
    log(client, org, happened_at="2000-01-01T00:00:00+00:00", summary="Old note", type="note")
    client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "status": "contacted"})
    items = client.get("/api/orgs/%d/timeline" % org["id"]).json()
    assert [i["kind"] for i in items] == ["status", "status", "interaction"]
    assert items[0]["to_status"] == "contacted"
    assert items[-1]["summary"] == "Old note"


def test_delete_interaction(client, org):
    i = log(client, org)
    assert client.delete("/api/interactions/%d" % i["id"]).status_code == 204
    assert client.get("/api/orgs/%d/interactions" % org["id"]).json() == []


def test_patch_nulls_for_required_fields_are_422(client, org):
    i = log(client, org)
    url = "/api/interactions/%d" % i["id"]
    for field in ("summary", "type", "happened_at"):
        r = client.patch(url, json={"updated_at": i["updated_at"], field: None})
        assert r.status_code == 422, field


def test_happened_at_must_be_iso_datetime(client, org):
    bad = client.post("/api/orgs/%d/interactions" % org["id"],
                      json={"type": "call", "summary": "x", "happened_at": "yesterday"})
    assert bad.status_code == 422
    z = log(client, org, happened_at="2026-11-01T10:00:00Z")
    assert z["happened_at"] == "2026-11-01T10:00:00.000000+00:00"
    r = client.patch("/api/interactions/%d" % z["id"], json={"updated_at": z["updated_at"], "happened_at": "nope"})
    assert r.status_code == 422


def test_next_step_due_must_be_an_iso_date(client, org):
    bad = client.post("/api/orgs/%d/interactions" % org["id"],
                      json={"type": "call", "summary": "x", "next_step_due": "next tuesday"})
    assert bad.status_code == 422
    i = log(client, org, next_step_due="2026-11-20")
    r = client.patch("/api/interactions/%d" % i["id"], json={"updated_at": i["updated_at"], "next_step_due": "soon"})
    assert r.status_code == 422
    r = client.patch("/api/interactions/%d" % i["id"], json={"updated_at": i["updated_at"], "next_step_due": None})
    assert r.json()["next_step_due"] is None


def test_contact_ownership_is_checked_inside_the_write_transaction(tmp_path, monkeypatch):
    import pytest
    from binder.db import connect, migrate
    from binder.errors import Invalid
    from binder.repo import interactions, orgs
    path = str(tmp_path / "x.db")
    conn = connect(path)
    migrate(conn, path)
    org = orgs.create(conn, {"name": "A", "tags": []}, "ana@example.com", ["ana@example.com"])
    seen = []
    real = interactions._check
    monkeypatch.setattr(interactions, "_check", lambda c, *a: (seen.append(c.in_transaction), real(c, *a))[1])
    with pytest.raises(Invalid):
        interactions.create(conn, org["id"], {"type": "call", "summary": "x", "contact_ids": [99]}, "ana@example.com")
    assert seen == [True]
    assert not conn.in_transaction


def test_times_are_normalised_to_utc_and_order_correctly(client, org):
    a = log(client, org, summary="A", happened_at="2026-11-01T10:00:00+01:00")  # 09:00 UTC
    b = log(client, org, summary="B", happened_at="2026-11-01T09:30:00Z")
    assert a["happened_at"] == "2026-11-01T09:00:00.000000+00:00"
    assert b["happened_at"] == "2026-11-01T09:30:00.000000+00:00"
    listed = client.get("/api/orgs/%d/interactions" % org["id"]).json()
    assert [i["summary"] for i in listed] == ["B", "A"]
    assert client.get("/api/orgs/%d" % org["id"]).json()["last_contact"] == b["happened_at"]
    r = client.patch("/api/interactions/%d" % a["id"],
                     json={"updated_at": a["updated_at"], "happened_at": "2026-11-01T12:00:00-03:00"})
    assert r.json()["happened_at"] == "2026-11-01T15:00:00.000000+00:00"


def test_naive_date_only_and_space_separated_times_are_422(client, org):
    for bad in ("2026-11-01T10:00:00", "2026-11-01", "2026-11-01 10:00:00+00:00"):
        r = client.post("/api/orgs/%d/interactions" % org["id"],
                        json={"type": "call", "summary": "x", "happened_at": bad})
        assert r.status_code == 422, bad


def test_interactions_of_missing_contact_is_404(client):
    assert client.get("/api/contacts/999/interactions").status_code == 404


def test_message_is_a_loggable_interaction_type(client, org):
    assert "message" in client.get("/api/meta").json()["interaction_types"]
    i = log(client, org, type="message", summary="Sent the proposal on WhatsApp",
            happened_at="2026-11-01T10:00:00+00:00")
    assert i["type"] == "message"
    assert i["channel"] is None  # a message does not record its channel; the summary says it
    j = client.patch("/api/interactions/%d" % i["id"],
                     json={"updated_at": i["updated_at"], "summary": "Sent it again"}).json()
    assert j["type"] == "message" and j["summary"] == "Sent it again"
    hit = client.get("/api/search?q=again").json()[0]
    assert hit["kind"] == "interaction" and hit["title"] == "message 2026-11-01"


def test_summarise_keeps_a_message_type():
    from binder.api.summarise import clean
    out = clean({"type": "message", "summary": " Sent it ", "contact_ids": []}, set())
    assert out["type"] == "message" and out["summary"] == "Sent it"


def test_migration_027_names_message_in_the_check_and_keeps_the_triggers(tmp_path, monkeypatch):
    import sqlite3

    import pytest

    from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate
    mig = tmp_path / "migs26"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 26:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v26.db")
    conn = connect(path)
    migrate(conn, path)
    t = "2026-11-01T10:00:00.000000+00:00"
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by) "
                 "VALUES ('acme','Acme','lead','lead','[]',?,?,'bo@example.com')", (t, t))
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,"
                 "updated_by,channel) VALUES (1,'call',?,'Talked','bo@example.com',?,?,'bo@example.com','video')", (t, t, t))
    before = [tuple(r) for r in conn.execute("SELECT * FROM interactions ORDER BY id")]

    monkeypatch.undo()
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 27
    assert "'message'" in conn.execute("SELECT sql FROM sqlite_master WHERE name = 'interactions'").fetchone()[0]
    assert [tuple(r) for r in conn.execute("SELECT * FROM interactions ORDER BY id")] == before
    assert {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'trigger'")} >= {
        "interaction_ai", "interaction_au", "interaction_ad"}
    # the rebuilt CHECK takes a message and still refuses anything else
    conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,"
                 "updated_by) VALUES (1,'message',?,'Texted','bo@example.com',?,?,'bo@example.com')", (t, t, t))
    assert conn.execute("SELECT title FROM search WHERE kind = 'interaction' AND ref_id = 2").fetchone()[0] == \
        "message 2026-11-01"
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO interactions(org_id,type,happened_at,summary,author_email,created_at,updated_at,"
                     "updated_by) VALUES (1,'fax',?,'x','bo@example.com',?,?,'bo@example.com')", (t, t, t))
    conn.execute("UPDATE interactions SET summary = 'Texted twice' WHERE id = 2")
    assert conn.execute("SELECT body FROM search WHERE kind = 'interaction' AND ref_id = 2").fetchone()[0] == \
        "Texted twice "
    conn.execute("DELETE FROM interactions WHERE id = 2")
    assert conn.execute("SELECT count(*) FROM search WHERE kind = 'interaction' AND ref_id = 2").fetchone()[0] == 0
