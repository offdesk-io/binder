from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate


def test_search_finds_each_kind(client, org):
    client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "summary": "Ceramics brand in Porto"})
    client.post("/api/orgs/%d/contacts" % org["id"], json={"name": "Rui Costa", "role": "Founder"})
    client.post("/api/orgs/%d/interactions" % org["id"], json={"type": "call", "summary": "Talked about the Lisbon pop-up"})

    hits = client.get("/api/search?q=porto").json()
    assert [(h["kind"], h["org_name"]) for h in hits] == [("org", "Acme Studio")]
    assert "\x02Porto\x03" in hits[0]["snippet"]

    assert client.get("/api/search?q=founder").json()[0]["kind"] == "contact"
    assert client.get("/api/search?q=lisb").json()[0]["kind"] == "interaction"  # prefix match


def test_search_ignores_accents_and_quotes(client):
    client.post("/api/orgs", json={"name": "Café Açores"})
    assert len(client.get("/api/search?q=acores").json()) == 1
    assert client.get('/api/search?q="').json() == []


def test_search_follows_edits_and_deletes(client, org):
    o = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "name": "Zebra Co"}).json()
    assert client.get("/api/search?q=acme").json() == []
    assert len(client.get("/api/search?q=zebra").json()) == 1
    client.delete("/api/orgs/%d" % o["id"])
    assert client.get("/api/search?q=zebra").json() == []


def test_empty_query(client):
    assert client.get("/api/search?q=").json() == []


def test_search_ids_are_integers(client, org):
    hit = client.get("/api/search?q=acme").json()[0]
    assert hit["id"] == org["id"] and "ref_id" not in hit and hit["org_id"] == org["id"]


def test_search_survives_control_characters(client, org):
    assert client.get("/api/search", params={"q": "\x00"}).json() == []
    assert client.get("/api/search", params={"q": "a\x00b"}).status_code == 200
    assert [h["kind"] for h in client.get("/api/search", params={"q": "ac\x00me"}).json()] == ["org"]


def test_search_query_is_capped_at_200_chars(client, org):
    assert client.get("/api/search", params={"q": "x" * 5000}).status_code == 200
    # the cap cuts the query, it does not reject it: words past 200 characters are ignored
    assert len(client.get("/api/search", params={"q": "acme" + " " * 300 + "zzz"}).json()) == 1


def test_interaction_title_is_type_and_date_only(client, org):
    client.post("/api/orgs/%d/interactions" % org["id"],
                json={"type": "call", "summary": "Pricing", "happened_at": "2026-11-01T10:00:00+00:00"})
    assert client.get("/api/search", params={"q": "000000"}).json() == []
    hit = client.get("/api/search", params={"q": "pricing"}).json()[0]
    assert hit["title"] == "call 2026-11-01"


def test_research_hits_say_whose_brief_they_are(ai_client, org):
    bo = ai_client.post("/api/orgs/%d/contacts" % org["id"], json={"name": "Bo"}).json()
    ai_client.post("/api/orgs/%d/research" % org["id"])
    ai_client.post("/api/contacts/%d/research" % bo["id"])
    hits = [h for h in ai_client.get("/api/search?q=fake").json() if h["kind"] == "research"]
    assert sorted((h["title"], h["contact_id"]) for h in hits) == [
        ("Research brief", None), ("Research brief: Bo", bo["id"])]


def test_other_hits_have_no_contact_id(client, org):
    hits = client.get("/api/search?q=acme").json()
    assert hits and all(h["contact_id"] is None for h in hits)


def test_search_body_holds_tags_as_words_and_the_sector_as_its_label(client, org):
    client.patch("/api/orgs/%d" % org["id"], json={
        "updated_at": org["updated_at"], "sector": "retail_ecommerce", "tags": ["web", "audit"],
        "summary": "Ceramics brand in Porto"})

    hit = client.get("/api/search?q=retail").json()[0]
    assert hit["kind"] == "org"
    assert "\x02Retail\x03" in hit["snippet"]
    assert "retail_ecommerce" not in hit["snippet"]
    assert "[" not in hit["snippet"] and '"' not in hit["snippet"]

    hit = client.get("/api/search?q=e-commerce").json()[0]
    assert hit["kind"] == "org"
    assert "\x02e-commerce\x03" in hit["snippet"]

    hit = client.get("/api/search?q=audit").json()[0]
    assert hit["kind"] == "org"
    assert "\x02audit\x03" in hit["snippet"]
    assert "[" not in hit["snippet"] and '"' not in hit["snippet"]

    # the label is enough: the stored key alone does not match
    assert client.get("/api/search?q=retail_ecommerce").json() == []


def test_search_follows_sector_and_tag_edits_as_plain_words(client, org):
    o = client.patch("/api/orgs/%d" % org["id"], json={
        "updated_at": org["updated_at"], "sector": "retail_ecommerce", "tags": ["web"]}).json()
    assert client.get("/api/search?q=e-commerce").json()
    o = client.patch("/api/orgs/%d" % org["id"], json={
        "updated_at": o["updated_at"], "sector": "healthcare", "tags": ["care"]}).json()
    assert client.get("/api/search?q=e-commerce").json() == []
    assert client.get("/api/search?q=web").json() == []
    hit = client.get("/api/search?q=healthcare").json()[0]
    assert hit["kind"] == "org" and "\x02Healthcare\x03" in hit["snippet"]
    assert client.get("/api/search?q=care").json()


def test_migration_026_refills_the_index_with_plain_words(tmp_path, monkeypatch):
    mig = tmp_path / "migs25"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 25:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v25.db")
    conn = connect(path)
    migrate(conn, path)
    t = "2026-11-01T10:00:00.000000+00:00"
    conn.execute(
        "INSERT INTO organisations(slug,name,kind,status,sector,tags,summary,created_at,updated_at,updated_by) "
        "VALUES ('acme','Acme Studio','lead','lead','retail_ecommerce','[\"web\", \"audit\"]','Ceramics brand',?,?,'bo@example.com')",
        (t, t))
    # at 025 the trigger indexed the raw stored text
    body = conn.execute("SELECT body FROM search WHERE kind = 'org' AND ref_id = 1").fetchone()[0]
    assert '["web", "audit"]' in body and "retail_ecommerce" in body

    monkeypatch.undo()
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 26
    body = conn.execute("SELECT body FROM search WHERE kind = 'org' AND ref_id = 1").fetchone()[0]
    assert "Retail and e-commerce" in body and "web audit" in body
    assert "[" not in body and "retail_ecommerce" not in body

    # the recreated triggers write plain words too
    conn.execute("UPDATE organisations SET sector = 'healthcare', tags = '[\"care\"]' WHERE id = 1")
    body = conn.execute("SELECT body FROM search WHERE kind = 'org' AND ref_id = 1").fetchone()[0]
    assert "Healthcare care" in body and "Retail" not in body
    conn.execute(
        "INSERT INTO organisations(slug,name,kind,status,sector,tags,created_at,updated_at,updated_by) "
        "VALUES ('bo','Bo Co','lead','lead','finance','[\"fintech\"]',?,?,'bo@example.com')", (t, t))
    body = conn.execute("SELECT body FROM search WHERE kind = 'org' AND ref_id = 2").fetchone()[0]
    assert "Finance fintech" in body
