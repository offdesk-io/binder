"""Suggested messages: written for a record, read, then copied, dismissed or marked sent. Marking one sent logs a
message in the timeline."""

import sqlite3

import pytest

from binder.db import MIGRATIONS as REAL_MIGRATIONS, connect, migrate
from binder.repo import suggestions

T = "2026-11-01T10:00:00.000000+00:00"


def _add(client, org, text="Hi Bo, any news on the proposal?", **extra):
    r = client.post("/api/orgs/%d/suggestions" % org["id"], json=dict({"text": text}, **extra))
    assert r.status_code == 201, r.text
    return r.json()


def _contact(client, org, name="Bo"):
    r = client.post("/api/orgs/%d/contacts" % org["id"], json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()


def test_a_new_suggestion_is_an_open_draft(client, org):
    c = _contact(client, org)
    s = _add(client, org, "  Hi Bo  ", contact_id=c["id"], channel="whatsapp", reason="No contact in 14 days")
    assert (s["text"], s["state"], s["draft"], s["channel"], s["reason"]) == ("Hi Bo", "open", True, "whatsapp", "No contact in 14 days")
    assert (s["org_name"], s["org_slug"], s["contact_name"], s["updated_by"]) == ("Acme Studio", "acme-studio", "Bo", "ana@example.com")
    assert client.get("/api/orgs/%d/suggestions" % org["id"]).json() == [s]
    assert client.get("/api/suggestions").json() == [s]


def test_the_lists_hold_open_messages_newest_first(client, org):
    a, b = _add(client, org, "first"), _add(client, org, "second")
    assert [x["id"] for x in client.get("/api/suggestions").json()] == [b["id"], a["id"]]
    assert [x["id"] for x in client.get("/api/suggestions?limit=1").json()] == [b["id"]]
    assert client.get("/api/suggestions?limit=0").status_code == 422


def test_a_suggestion_is_refused_without_words_or_with_a_bad_channel_or_a_stranger_contact(client, org):
    other = client.post("/api/orgs", json={"name": "Bolt"}).json()
    stranger = _contact(client, other)
    url = "/api/orgs/%d/suggestions" % org["id"]
    assert client.post(url, json={"text": "   "}).status_code == 422
    assert client.post(url, json={"text": "x", "channel": "pigeon"}).status_code == 422
    assert client.post(url, json={"text": "x", "contact_id": stranger["id"]}).status_code == 422
    assert client.post(url, json={"text": "x", "extra": 1}).status_code == 422
    assert client.post("/api/orgs/999/suggestions", json={"text": "x"}).status_code == 404
    assert client.get("/api/orgs/999/suggestions").status_code == 404
    assert client.get("/api/suggestions").json() == []


def test_dismiss_takes_it_off_the_lists_and_keeps_the_row(client, org):
    s = _add(client, org)
    r = client.post("/api/suggestions/%d/dismiss" % s["id"], json={"updated_at": s["updated_at"]})
    assert r.status_code == 200 and r.json()["state"] == "dismissed"
    assert client.get("/api/suggestions").json() == []
    assert client.get("/api/orgs/%d/interactions" % org["id"]).json() == []
    assert suggestions.get(_conn(client), s["id"])["state"] == "dismissed"


def test_mark_sent_logs_a_message_with_its_contact_and_closes_it(client, org):
    c = _contact(client, org)
    s = _add(client, org, "Hi Bo", contact_id=c["id"])
    r = client.post("/api/suggestions/%d/sent" % s["id"], json={"updated_at": s["updated_at"]})
    assert r.status_code == 200 and r.json()["state"] == "sent"
    [logged] = client.get("/api/orgs/%d/interactions" % org["id"]).json()
    assert (logged["type"], logged["summary"], logged["contact_ids"], logged["author_email"]) == (
        "message", "Sent: Hi Bo", [c["id"]], "ana@example.com")
    assert client.get("/api/suggestions").json() == []
    assert client.get("/api/orgs/%d" % org["id"]).json()["last_contact"] is not None


def test_a_stale_or_already_closed_suggestion_is_a_409_and_logs_nothing(client, org):
    s = _add(client, org)
    stale = client.post("/api/suggestions/%d/sent" % s["id"], json={"updated_at": "2000-01-01T00:00:00.000000+00:00"})
    assert stale.status_code == 409 and stale.json()["current"]["id"] == s["id"]
    done = client.post("/api/suggestions/%d/dismiss" % s["id"], json={"updated_at": s["updated_at"]}).json()
    again = client.post("/api/suggestions/%d/sent" % s["id"], json={"updated_at": done["updated_at"]})
    assert again.status_code == 409 and again.json()["detail"] == "Already dismissed"
    assert client.get("/api/orgs/%d/interactions" % org["id"]).json() == []
    assert client.post("/api/suggestions/999/sent", json={"updated_at": "x"}).status_code == 404


def test_the_repo_insert_is_what_a_runner_calls(client, org):
    conn = _conn(client)
    s = suggestions.add(conn, org["id"], {"text": "Checking in", "draft": False}, "runner@example.com")
    assert (s["draft"], s["state"], s["updated_by"], s["contact_id"], s["channel"]) == (False, "open", "runner@example.com", None, None)
    with pytest.raises(Exception):
        suggestions.add(conn, org["id"], {"text": ""}, "runner@example.com")
    assert [x["id"] for x in suggestions.list_open(conn)] == [s["id"]]


def test_deleting_the_contact_keeps_the_message_and_deleting_the_organisation_removes_it(client, org):
    c = _contact(client, org)
    s = _add(client, org, contact_id=c["id"])
    assert client.delete("/api/contacts/%d" % c["id"]).status_code == 204
    kept = client.get("/api/suggestions").json()
    assert [(x["id"], x["contact_id"], x["contact_name"]) for x in kept] == [(s["id"], None, None)]
    assert client.delete("/api/orgs/%d" % org["id"]).status_code == 204
    assert client.get("/api/suggestions").json() == []


def test_every_route_needs_the_team_and_a_write_needs_x_binder(make_client, org, client):
    anon = make_client()
    assert anon.get("/api/suggestions").status_code == 401
    ana = make_client()
    ana.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk"})
    assert ana.post("/api/orgs/1/suggestions", json={"text": "x"}).status_code == 403


def _conn(client):
    return connect(client.app.state.settings.db_path)


def test_migration_020_adds_the_table_to_a_v19_database_and_keeps_every_row(tmp_path, monkeypatch):
    mig = tmp_path / "migs19"
    mig.mkdir()
    for f in REAL_MIGRATIONS.glob("*.sql"):
        if int(f.name[:3]) <= 19:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v19.db")
    conn = connect(path)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 19
    conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by) "
                 "VALUES ('acme','Acme','lead','lead','[]',?,?,'u')", (T, T))
    conn.execute("INSERT INTO contacts(org_id,name,created_at,updated_at,updated_by) VALUES (1,'Bo',?,?,'u')", (T, T))
    conn.commit()
    monkeypatch.undo()
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 20
    assert conn.execute("SELECT count(*) FROM organisations").fetchone()[0] == 1
    assert conn.execute("SELECT count(*) FROM suggested_messages").fetchone()[0] == 0
    conn.execute("INSERT INTO suggested_messages(org_id,contact_id,text,created_at,updated_at,updated_by) VALUES (1,1,'x',?,?,'u')", (T, T))
    row = conn.execute("SELECT channel, draft, state FROM suggested_messages").fetchone()
    assert tuple(row) == (None, 1, "open")
    for bad in ("state", "channel", "draft"):
        value = {"state": "'gone'", "channel": "'pigeon'", "draft": "2"}[bad]
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO suggested_messages(org_id,text,%s,created_at,updated_at,updated_by) VALUES (1,'x',%s,?,?,'u')" % (bad, value), (T, T))
    conn.execute("DELETE FROM contacts")
    assert conn.execute("SELECT contact_id FROM suggested_messages").fetchone()[0] is None
    conn.execute("DELETE FROM organisations")
    assert conn.execute("SELECT count(*) FROM suggested_messages").fetchone()[0] == 0


def test_a_very_long_message_can_be_marked_sent(client, org):
    text = "x" * 5000  # the longest a suggestion can be; an interaction summary has no limit of its own
    s = _add(client, org, text)
    assert client.post("/api/suggestions/%d/sent" % s["id"], json={"updated_at": s["updated_at"]}).status_code == 200
    [logged] = client.get("/api/orgs/%d/interactions" % org["id"]).json()
    assert logged["summary"] == "Sent: " + text


def test_the_overview_leaves_out_messages_of_records_that_are_closed_and_brings_them_back_on_reopen(client, org):
    s = _add(client, org)
    other = client.post("/api/orgs", json={"name": "Bolt"}).json()
    keep = _add(client, other, "stays")
    assert {x["id"] for x in client.get("/api/suggestions").json()} == {s["id"], keep["id"]}
    for status in ("lost", "parked", "dropped"):
        cur = client.get("/api/orgs/%d" % org["id"]).json()
        assert client.patch("/api/orgs/%d" % org["id"], json={"status": status, "updated_at": cur["updated_at"]}).status_code == 200
        assert [x["id"] for x in client.get("/api/suggestions").json()] == [keep["id"]]
        assert [x["id"] for x in client.get("/api/orgs/%d/suggestions" % org["id"]).json()] == [s["id"]]  # per record: as it was
    cur = client.get("/api/orgs/%d" % org["id"]).json()
    client.patch("/api/orgs/%d" % org["id"], json={"status": "contacted", "updated_at": cur["updated_at"]})
    assert {x["id"] for x in client.get("/api/suggestions").json()} == {s["id"], keep["id"]}
    # a client that is past is closed, and one that is paused still shows
    cur = client.get("/api/orgs/%d" % other["id"]).json()
    won = client.patch("/api/orgs/%d" % other["id"], json={"status": "won", "updated_at": cur["updated_at"]}).json()
    assert won["kind"] == "client" and keep["id"] in [x["id"] for x in client.get("/api/suggestions").json()]
    paused = client.patch("/api/orgs/%d" % other["id"], json={"status": "paused", "updated_at": won["updated_at"]}).json()
    assert {x["id"] for x in client.get("/api/suggestions").json()} == {s["id"], keep["id"]}
    client.patch("/api/orgs/%d" % other["id"], json={"status": "past", "updated_at": paused["updated_at"]})
    assert [x["id"] for x in client.get("/api/suggestions").json()] == [s["id"]]
