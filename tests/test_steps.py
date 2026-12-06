"""Planned steps: several per record, the first one copied into the organisation's next_step and next_step_due,
each ticked into the timeline when done."""

from tests.conftest import TEAM


def _add(client, org, text, due=None, type_=None):
    body = {"text": text}
    if due:
        body["due"] = due
    if type_:
        body["type"] = type_
    r = client.post("/api/orgs/%d/steps" % org["id"], json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _org(client, org):
    return client.get("/api/orgs/%d" % org["id"]).json()


def _logged(client, org):
    return client.get("/api/orgs/%d/interactions" % org["id"]).json()


def test_a_new_step_is_a_note_and_becomes_the_next_step(client, org):
    s = _add(client, org, "  Send the proposal ", due="2026-12-10")
    assert (s["type"], s["text"], s["due"], s["org_id"]) == ("note", "Send the proposal", "2026-12-10", org["id"])
    assert s["updated_by"] == "ana@example.com"
    o = _org(client, org)
    assert (o["next_step"], o["next_step_due"]) == ("Send the proposal", "2026-12-10")
    assert o["updated_at"] > org["updated_at"]
    assert [x["id"] for x in o["steps"]] == [s["id"]]


def test_the_next_step_is_dated_before_undated_then_earliest_then_oldest(client, org):
    undated = _add(client, org, "Ask for a referral")
    late = _add(client, org, "Follow up", due="2026-12-20")
    early = _add(client, org, "Call Bo", due="2026-12-05", type_="call")
    tie = _add(client, org, "Email Bo", due="2026-12-05", type_="email")
    o = _org(client, org)
    assert [x["id"] for x in o["steps"]] == [early["id"], tie["id"], late["id"], undated["id"]]
    assert (o["next_step"], o["next_step_due"]) == ("Call Bo", "2026-12-05")


def test_a_later_step_leaves_the_record_alone(client, org):
    _add(client, org, "Call Bo", due="2026-12-05")
    before = _org(client, org)
    _add(client, org, "Follow up", due="2026-12-20")
    after = _org(client, org)
    assert after["updated_at"] == before["updated_at"]
    assert len(after["steps"]) == 2


def test_editing_a_step_can_move_the_next_step(client, org):
    a = _add(client, org, "Call Bo", due="2026-12-05")
    _add(client, org, "Follow up", due="2026-12-20")
    r = client.patch("/api/steps/%d" % a["id"], json={"updated_at": a["updated_at"], "due": "2026-12-30",
                                                      "type": "call"})
    assert r.status_code == 200, r.text
    assert (r.json()["due"], r.json()["type"]) == ("2026-12-30", "call")
    o = _org(client, org)
    assert (o["next_step"], o["next_step_due"]) == ("Follow up", "2026-12-20")


def test_a_stale_step_edit_is_409_with_the_step(client, org):
    a = _add(client, org, "Call Bo")
    client.patch("/api/steps/%d" % a["id"], json={"updated_at": a["updated_at"], "text": "Call Bo today"})
    r = client.patch("/api/steps/%d" % a["id"], json={"updated_at": a["updated_at"], "text": "Something else"})
    assert r.status_code == 409
    assert r.json()["current"]["text"] == "Call Bo today"


def test_steps_refuse_bad_input(client, org):
    assert client.post("/api/orgs/%d/steps" % org["id"], json={"text": "  "}).status_code == 422
    assert client.post("/api/orgs/%d/steps" % org["id"], json={"text": "X", "type": "lunch"}).status_code == 422
    assert client.post("/api/orgs/%d/steps" % org["id"], json={"text": "X", "due": "soon"}).status_code == 422
    assert client.post("/api/orgs/999/steps", json={"text": "X"}).status_code == 404
    a = _add(client, org, "Call Bo")
    assert client.patch("/api/steps/%d" % a["id"], json={"updated_at": a["updated_at"], "text": None}).status_code == 422
    assert client.patch("/api/steps/999", json={"updated_at": "x"}).status_code == 404
    assert _org(client, org)["steps"][0]["text"] == "Call Bo"


def test_ticking_a_step_logs_it_with_its_type_and_brings_up_the_next(client, org):
    call = _add(client, org, "Call Bo", due="2026-12-05", type_="call")
    _add(client, org, "Send the proposal", due="2026-12-10")
    r = client.post("/api/steps/%d/done" % call["id"], json={"updated_at": call["updated_at"]},
                    headers={"x-offdesk-email": "rui@example.com", "x-offdesk-name": "Rui"})
    assert r.status_code == 200, r.text
    o = r.json()
    assert (o["next_step"], o["next_step_due"]) == ("Send the proposal", "2026-12-10")
    assert [x["text"] for x in o["steps"]] == ["Send the proposal"]
    (logged,) = _logged(client, org)
    assert (logged["type"], logged["summary"], logged["author_email"]) == ("call", "Done: Call Bo", "rui@example.com")
    assert logged["happened_at"] == o["last_contact"]


def test_ticking_a_later_step_keeps_the_next_step(client, org):
    _add(client, org, "Call Bo", due="2026-12-05")
    later = _add(client, org, "Send the proposal", due="2026-12-10")
    o = client.post("/api/steps/%d/done" % later["id"], json={"updated_at": later["updated_at"]}).json()
    assert o["next_step"] == "Call Bo"
    assert _logged(client, org)[0]["summary"] == "Done: Send the proposal"


def test_a_stale_tick_is_409_and_logs_nothing(client, org):
    a = _add(client, org, "Call Bo")
    client.patch("/api/steps/%d" % a["id"], json={"updated_at": a["updated_at"], "text": "Call Bo today"})
    r = client.post("/api/steps/%d/done" % a["id"], json={"updated_at": a["updated_at"]})
    assert r.status_code == 409
    assert _logged(client, org) == []
    assert client.post("/api/steps/999/done", json={"updated_at": "x"}).status_code == 404


def test_a_failed_tick_logs_nothing_and_keeps_the_step(client, org, monkeypatch):
    from binder.repo import steps

    a = _add(client, org, "Call Bo")

    def broken(*args):
        raise RuntimeError("disk full")

    monkeypatch.setattr(steps, "sync", broken)
    try:
        client.post("/api/steps/%d/done" % a["id"], json={"updated_at": a["updated_at"]})
    except RuntimeError:
        pass
    monkeypatch.undo()
    assert _logged(client, org) == []
    assert [x["id"] for x in _org(client, org)["steps"]] == [a["id"]]


def test_deleting_a_step_brings_up_the_next(client, org):
    a = _add(client, org, "Call Bo", due="2026-12-05")
    _add(client, org, "Follow up")
    assert client.delete("/api/steps/%d" % a["id"]).status_code == 204
    o = _org(client, org)
    assert (o["next_step"], o["next_step_due"]) == ("Follow up", None)
    assert client.delete("/api/steps/%d" % a["id"]).status_code == 404
    assert _logged(client, org) == []


def test_step_writes_need_x_binder(make_client):
    c = make_client()
    assert c.post("/api/orgs/1/steps", json={"text": "X"}, headers=TEAM).status_code == 403
    assert c.delete("/api/steps/1", headers=TEAM).status_code == 403


def test_the_record_fields_edit_the_first_step(client, org):
    _add(client, org, "Call Bo", due="2026-12-05")
    later = _add(client, org, "Follow up", due="2026-12-20")
    o = _org(client, org)
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": o["updated_at"], "next_step": "Call Bo first"})
    assert r.status_code == 200, r.text
    o = r.json()
    assert [(x["text"], x["due"]) for x in o["steps"]] == [("Call Bo first", "2026-12-05"), ("Follow up", "2026-12-20")]
    # Clearing both fields deletes the first step, and the one after it becomes the next step.
    o = client.patch("/api/orgs/%d" % org["id"], json={
        "updated_at": o["updated_at"], "next_step": None, "next_step_due": None}).json()
    assert (o["next_step"], o["next_step_due"]) == ("Follow up", "2026-12-20")
    assert [x["id"] for x in o["steps"]] == [later["id"]]


def test_the_record_fields_make_a_step_when_there_is_none(client, org):
    o = client.patch("/api/orgs/%d" % org["id"], json={
        "updated_at": org["updated_at"], "next_step_due": "2026-12-05"}).json()
    assert (o["next_step"], o["next_step_due"]) == (None, "2026-12-05")
    assert [(x["text"], x["due"], x["type"]) for x in o["steps"]] == [("", "2026-12-05", "note")]
    o = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": o["updated_at"], "next_step": "Call Bo"}).json()
    assert (o["next_step"], o["next_step_due"]) == ("Call Bo", "2026-12-05")
    assert len(o["steps"]) == 1


def test_a_new_record_with_a_next_step_has_it_as_a_step(client):
    o = client.post("/api/orgs", json={"name": "Beta Lda", "next_step": "Intro call", "next_step_due": "2026-12-08"}).json()
    assert (o["next_step"], o["next_step_due"]) == ("Intro call", "2026-12-08")
    assert [(x["text"], x["due"]) for x in o["steps"]] == [("Intro call", "2026-12-08")]
    assert client.post("/api/orgs", json={"name": "Gamma"}).json()["steps"] == []


def test_mark_done_ticks_the_first_step(client, org):
    _add(client, org, "Follow up")
    _add(client, org, "Call Bo", due="2026-12-05", type_="call")
    o = _org(client, org)
    r = client.post("/api/orgs/%d/next-step/done" % org["id"], json={"updated_at": o["updated_at"]})
    assert r.status_code == 200, r.text
    assert r.json()["next_step"] == "Follow up"
    assert _logged(client, org)[0]["type"] == "call"


def test_deleting_the_record_deletes_its_steps(client, org):
    _add(client, org, "Call Bo")
    assert client.delete("/api/orgs/%d" % org["id"]).status_code == 204
    o = client.post("/api/orgs", json={"name": "Beta"}).json()
    assert o["steps"] == []


def test_the_calendar_reads_the_first_step(client, org):
    _add(client, org, "Follow up", due="2026-12-20")
    _add(client, org, "Call Bo", due="2026-12-05")
    items = client.get("/api/calendar?from=2026-12-01&to=2026-12-31").json()["items"]
    steps = [i for i in items if i["kind"] == "next_step"]
    assert [(i["text"], i["date"]) for i in steps] == [("Call Bo", "2026-12-05")]
