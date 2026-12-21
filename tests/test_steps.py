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


def test_a_new_step_is_a_message_and_becomes_the_next_step(client, org):
    s = _add(client, org, "  Send the proposal ", due="2026-12-10")
    assert (s["type"], s["text"], s["due"], s["org_id"]) == ("message", "Send the proposal", "2026-12-10", org["id"])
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
    assert (logged["type"], logged["summary"], logged["author_email"]) == ("call", "Call Bo", "rui@example.com")
    assert logged["happened_at"] == o["last_contact"]


def test_ticking_a_later_step_keeps_the_next_step(client, org):
    _add(client, org, "Call Bo", due="2026-12-05")
    later = _add(client, org, "Send the proposal", due="2026-12-10")
    o = client.post("/api/steps/%d/done" % later["id"], json={"updated_at": later["updated_at"]}).json()
    assert o["next_step"] == "Call Bo"
    assert _logged(client, org)[0]["summary"] == "Send the proposal"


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
    assert [(x["text"], x["due"], x["type"]) for x in o["steps"]] == [("", "2026-12-05", "message")]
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


def test_the_calendar_lists_every_step(client, org):
    _add(client, org, "Follow up", due="2026-12-20")
    _add(client, org, "Call Bo", due="2026-12-05")
    items = client.get("/api/calendar?from=2026-12-01&to=2026-12-31").json()["items"]
    steps = [i for i in items if i["kind"] == "next_step"]
    assert [(i["text"], i["date"]) for i in steps] == [("Call Bo", "2026-12-05"), ("Follow up", "2026-12-20")]


def _timed(client, org, **extra):
    body = {"text": "Workshop", "type": "meeting", "due": "2026-12-20"}
    body.update(extra)
    return client.post("/api/orgs/%d/steps" % org["id"], json=body)


def test_message_is_a_step_and_an_interaction_type(client, org):
    s = _add(client, org, "Ping Bo on WhatsApp", type_="message")
    assert s["type"] == "message"
    assert "message" in client.get("/api/meta").json()["interaction_types"]
    r = client.post("/api/orgs/%d/interactions" % org["id"], json={"type": "message", "summary": "Pinged Bo"})
    assert r.status_code == 201 and r.json()["type"] == "message"


def test_a_step_has_no_time_unless_given_one(client, org):
    s = _add(client, org, "Call Bo", due="2026-12-05")
    assert (s["start_time"], s["duration_minutes"]) == (None, None)


def test_a_time_gets_an_hour_unless_a_length_is_given(client, org):
    s = _timed(client, org, start_time="14:30")
    assert s.status_code == 201, s.text
    assert (s.json()["start_time"], s.json()["duration_minutes"]) == ("14:30", 30)
    s = _timed(client, org, start_time="09:00", duration_minutes=45)
    assert (s.json()["start_time"], s.json()["duration_minutes"]) == ("09:00", 45)


def test_time_and_length_are_validated(client, org):
    for body, text in (({"start_time": "14:30", "due": None}, "start_time needs a due date"),
                       ({"duration_minutes": 30}, "duration_minutes needs a start_time")):
        r = _timed(client, org, **body)
        assert r.status_code == 422, (body, r.text)
        assert text in r.text
    for body in ({"start_time": "25:00"}, {"start_time": "2pm"}, {"start_time": "14:30", "duration_minutes": 0},
                 {"start_time": "14:30", "duration_minutes": 1441}):
        assert _timed(client, org, **body).status_code == 422, body


def test_a_patch_changes_the_time_and_clearing_it_or_the_date_clears_the_length(client, org):
    s = _timed(client, org, start_time="14:30", duration_minutes=45).json()
    r = client.patch("/api/steps/%d" % s["id"], json={"updated_at": s["updated_at"], "start_time": "16:00"})
    assert r.status_code == 200, r.text
    assert (r.json()["start_time"], r.json()["duration_minutes"]) == ("16:00", 45)
    r2 = client.patch("/api/steps/%d" % s["id"], json={"updated_at": r.json()["updated_at"], "duration_minutes": 90})
    assert r2.json()["duration_minutes"] == 90
    r3 = client.patch("/api/steps/%d" % s["id"], json={"updated_at": r2.json()["updated_at"], "start_time": None})
    assert (r3.json()["start_time"], r3.json()["duration_minutes"]) == (None, None)
    r4 = client.patch("/api/steps/%d" % s["id"], json={"updated_at": r3.json()["updated_at"], "start_time": "10:00"})
    r5 = client.patch("/api/steps/%d" % s["id"], json={"updated_at": r4.json()["updated_at"], "due": None})
    assert r5.status_code == 200, r5.text
    assert (r5.json()["due"], r5.json()["start_time"], r5.json()["duration_minutes"]) == (None, None, None)
    r6 = client.patch("/api/steps/%d" % s["id"], json={"updated_at": r5.json()["updated_at"], "start_time": "10:00"})
    assert r6.status_code == 422


def test_ticking_a_timed_meeting_logs_it_at_that_day_and_time_in_lisbon(client, org):
    # 14:30 in Lisbon in December is UTC, and in July an hour earlier in UTC.
    winter = _timed(client, org, start_time="14:30").json()
    summer = _timed(client, org, start_time="14:30", due="2026-07-20", text="Summer workshop").json()
    for s in (winter, summer):
        assert client.post("/api/steps/%d/done" % s["id"], json={"updated_at": s["updated_at"]}).status_code == 200
    logged = {i["summary"]: i for i in _logged(client, org)}
    assert logged["Workshop"]["happened_at"] == "2026-12-20T14:30:00.000000+00:00"
    assert logged["Workshop"]["type"] == "meeting"
    assert logged["Summer workshop"]["happened_at"] == "2026-07-20T13:30:00.000000+00:00"


def test_ticking_a_step_without_a_time_logs_it_now(client, org):
    s = _add(client, org, "Call Bo", due="2020-01-01", type_="call")
    assert client.post("/api/steps/%d/done" % s["id"], json={"updated_at": s["updated_at"]}).status_code == 200
    assert _logged(client, org)[0]["happened_at"] > "2026-01-01"


def test_marking_the_next_step_done_uses_its_time_too(client, org):
    s = _timed(client, org, start_time="09:15")
    o = _org(client, org)
    r = client.post("/api/orgs/%d/next-step/done" % org["id"], json={"updated_at": o["updated_at"]})
    assert r.status_code == 200, r.text
    assert _logged(client, org)[0]["happened_at"] == "2026-12-20T09:15:00.000000+00:00"
    assert s.json()["start_time"] == "09:15"


def test_the_calendar_and_upcoming_steps_carry_the_time(client, org):
    client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "status": "contacted"})
    _timed(client, org, start_time="14:30", duration_minutes=30)
    cal = client.get("/api/calendar?from=2026-12-01&to=2026-12-31").json()
    item = [i for i in cal["items"] if i["kind"] == "next_step"][0]
    assert (item["start_time"], item["duration_minutes"]) == ("14:30", 30)
    up = client.get("/api/steps/upcoming").json()
    assert (up[0]["start_time"], up[0]["duration_minutes"]) == ("14:30", 30)


def test_clearing_the_organisations_next_step_date_clears_the_time(client, org):
    _timed(client, org, start_time="14:30")
    o = _org(client, org)
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": o["updated_at"], "next_step_due": None})
    assert r.status_code == 200, r.text
    step = _org(client, org)["steps"][0]
    assert (step["due"], step["start_time"], step["duration_minutes"]) == (None, None, None)


def _contact(client, org, name):
    return client.post("/api/orgs/%d/contacts" % org["id"], json={"name": name}).json()


def test_a_step_names_its_contacts_sorted_and_the_org_and_upcoming_carry_them(client, org):
    bo, rui = _contact(client, org, "Bo"), _contact(client, org, "Rui")
    r = client.post("/api/orgs/%d/steps" % org["id"], json={"text": "Call", "contact_ids": [rui["id"], bo["id"]]})
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["contact_ids"] == sorted([bo["id"], rui["id"]])
    assert _add(client, org, "Plain")["contact_ids"] == []
    assert _org(client, org)["steps"][0]["contact_ids"] == s["contact_ids"]
    client.patch("/api/orgs/%d" % org["id"], json={"updated_at": _org(client, org)["updated_at"], "status": "contacted"})
    assert client.get("/api/steps/upcoming").json()[0]["contact_ids"] == s["contact_ids"]


def test_a_patch_replaces_a_steps_contacts_and_leaves_them_when_absent(client, org):
    bo, rui = _contact(client, org, "Bo"), _contact(client, org, "Rui")
    s = client.post("/api/orgs/%d/steps" % org["id"], json={"text": "Call", "contact_ids": [bo["id"]]}).json()
    r = client.patch("/api/steps/%d" % s["id"], json={"updated_at": s["updated_at"], "contact_ids": [rui["id"]]})
    assert r.status_code == 200 and r.json()["contact_ids"] == [rui["id"]]
    s = r.json()
    r = client.patch("/api/steps/%d" % s["id"], json={"updated_at": s["updated_at"], "text": "Call again"})
    assert r.json()["contact_ids"] == [rui["id"]]
    s = r.json()
    r = client.patch("/api/steps/%d" % s["id"], json={"updated_at": s["updated_at"], "contact_ids": []})
    assert r.json()["contact_ids"] == []


def test_a_step_refuses_a_contact_of_another_organisation(client, org):
    other = client.post("/api/orgs", json={"name": "Elsewhere Ltd"}).json()
    stranger = _contact(client, other, "Stranger")
    r = client.post("/api/orgs/%d/steps" % org["id"], json={"text": "Call", "contact_ids": [stranger["id"]]})
    assert r.status_code == 422, r.text
    s = _add(client, org, "Call")
    r = client.patch("/api/steps/%d" % s["id"], json={"updated_at": s["updated_at"], "contact_ids": [stranger["id"]]})
    assert r.status_code == 422, r.text
    assert client.get("/api/steps/upcoming").status_code == 200
    assert _org(client, org)["steps"][0]["contact_ids"] == []


def test_ticking_a_step_gives_its_contacts_to_the_logged_interaction(client, org):
    bo = _contact(client, org, "Bo")
    s = client.post("/api/orgs/%d/steps" % org["id"],
                    json={"text": "Call Bo", "type": "call", "contact_ids": [bo["id"]]}).json()
    assert client.post("/api/steps/%d/done" % s["id"], json={"updated_at": s["updated_at"]}).status_code == 200
    (i,) = _logged(client, org)
    assert i["type"] == "call" and i["summary"] == "Call Bo" and i["contact_ids"] == [bo["id"]]


def test_marking_the_next_step_done_gives_its_contacts_too(client, org):
    bo = _contact(client, org, "Bo")
    client.post("/api/orgs/%d/steps" % org["id"], json={"text": "Call Bo", "contact_ids": [bo["id"]]})
    o = _org(client, org)
    assert client.post("/api/orgs/%d/next-step/done" % org["id"], json={"updated_at": o["updated_at"]}).status_code == 200
    assert _logged(client, org)[0]["contact_ids"] == [bo["id"]]


def test_a_time_goes_with_any_step_type(client, org):
    for t in ("call", "email", "message"):
        r = client.post("/api/orgs/%d/steps" % org["id"],
                        json={"text": "Do %s" % t, "type": t, "due": "2026-12-20", "start_time": "10:00"})
        assert r.status_code == 201, r.text
        assert r.json()["start_time"] == "10:00" and r.json()["duration_minutes"] == 30


def test_a_step_is_never_a_note(client, org):
    r = client.post("/api/orgs/%d/steps" % org["id"], json={"text": "x", "type": "note"})
    assert r.status_code == 422
    s = _add(client, org, "Ring")
    r = client.patch("/api/steps/%d" % s["id"], json={"updated_at": s["updated_at"], "type": "note"})
    assert r.status_code == 422
    assert client.get("/api/meta").json()["step_types"] == ["call", "email", "meeting", "message"]


def test_the_organisations_next_step_fields_carry_a_time_and_a_type(client, org):
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": org["updated_at"], "next_step": "Call Bo",
                                                       "next_step_due": "2026-12-10", "next_step_time": "16:00",
                                                       "next_step_type": "call"})
    assert r.status_code == 200, r.text
    [st] = r.json()["steps"]
    assert (st["type"], st["start_time"], st["duration_minutes"]) == ("call", "16:00", 30)
    # left out, both stay; the words change under them
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": r.json()["updated_at"], "next_step": "Call Bo now"})
    [st] = r.json()["steps"]
    assert (st["text"], st["type"], st["start_time"]) == ("Call Bo now", "call", "16:00")
    # a time alone moves it, null clears it, a bad one is refused
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": r.json()["updated_at"], "next_step_time": "17:00"})
    assert r.json()["steps"][0]["start_time"] == "17:00"
    r = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": r.json()["updated_at"], "next_step_time": None})
    assert r.json()["steps"][0]["start_time"] is None
    bad = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": r.json()["updated_at"], "next_step_type": "note"})
    assert bad.status_code == 422
    bad = client.patch("/api/orgs/%d" % org["id"], json={"updated_at": r.json()["updated_at"], "next_step_time": "9am"})
    assert bad.status_code == 422


def test_a_new_organisation_can_start_with_a_timed_step(client):
    r = client.post("/api/orgs", json={"name": "Timed Lda", "next_step": "Call", "next_step_due": "2026-12-04",
                                       "next_step_time": "09:30", "next_step_type": "call"})
    assert r.status_code == 201, r.text
    [st] = r.json()["steps"]
    assert (st["type"], st["start_time"]) == ("call", "09:30")
    bad = client.post("/api/orgs", json={"name": "Dateless Lda", "next_step": "Call", "next_step_time": "09:30"})
    assert bad.status_code == 422


def test_a_step_can_be_read_by_its_id(client, org):
    s = _add(client, org, "Send the proposal", due="2026-12-10")
    assert client.get("/api/steps/%d" % s["id"]).json() == s
    assert client.get("/api/steps/99999").status_code == 404


def test_a_type_alone_with_no_step_to_put_it_on_is_refused(client):
    o = client.post("/api/orgs", json={"name": "Typeless Lda"}).json()
    r = client.patch("/api/orgs/%d" % o["id"], json={"updated_at": o["updated_at"], "next_step_type": "call"})
    assert r.status_code == 422 and "next_step_type" in r.text
    assert client.post("/api/orgs", json={"name": "Typed Lda", "next_step_type": "call"}).status_code == 422
    # with words or a due date, it is the new step's type
    r = client.post("/api/orgs", json={"name": "Dated Lda", "next_step_due": "2026-12-04", "next_step_type": "call"})
    assert r.status_code == 201 and r.json()["steps"][0]["type"] == "call"
