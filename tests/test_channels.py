"""The `channel` of a step or logged interaction: what each type takes, how it moves with the type, ticking, the
titles, and the draft suggestions."""

import datetime

import pytest

from binder import statuses, suggest
from binder.ai import FakeAI, SUGGEST_SYSTEM
from binder.db import connect
from binder.repo import suggestions

TODAY = datetime.date(2026, 11, 20)


def _step(client, org, type_="call", **extra):
    r = client.post("/api/orgs/%d/steps" % org["id"], json=dict({"type": type_, "text": "Catch up"}, **extra))
    assert r.status_code == 201, r.text
    return r.json()


def _log(client, org, type_="call", **extra):
    r = client.post("/api/orgs/%d/interactions" % org["id"], json=dict({"type": type_, "summary": "Hi"}, **extra))
    assert r.status_code == 201, r.text
    return r.json()


def _get_org(client, org):
    return client.get("/api/orgs/%d" % org["id"]).json()


def test_shared_values_are_spelled_as_the_contact_channels():
    values = {c for cs in statuses.TYPE_CHANNELS.values() for c in cs}
    assert set(statuses.CHANNELS) - values == {"email"}
    assert values == set(statuses.CHANNEL_VERBS)


@pytest.mark.parametrize("type_,channel,verb", [
    ("call", None, "Call"), ("email", None, "Email"), ("meeting", None, "Meeting"), ("message", None, "Message"),
    ("note", None, "Note"), ("call", "phone", "Phone call"), ("call", "video", "Video call"),
    ("meeting", "in_person", "In-person meeting"), ("message", "whatsapp", "WhatsApp message"),
    ("message", "linkedin", "LinkedIn message"), ("message", "sms", "Text message"),
    ("message", "slack", "Slack message")])
def test_display_verb(type_, channel, verb):
    assert statuses.display_verb(type_, channel) == verb


@pytest.mark.parametrize("type_,channel,detail", [
    ("call", "sms", "The channel of a call must be one of phone, video, or null"),
    ("meeting", "video", "The channel of a meeting must be one of in_person, or null"),
    ("message", "phone", "The channel of a message must be one of whatsapp, linkedin, sms, slack, or null"),
    ("email", "phone", "An email has no channel"),
    ("call", "", "The channel of a call must be one of phone, video, or null")])
def test_a_channel_that_does_not_fit_is_422(client, org, type_, channel, detail):
    for path, words in (("steps", "text"), ("interactions", "summary")):
        r = client.post("/api/orgs/%d/%s" % (org["id"], path), json={"type": type_, words: "x", "channel": channel})
        assert (r.status_code, r.json()["detail"]) == (422, detail)


def test_a_note_has_no_channel(client, org):
    r = client.post("/api/orgs/%d/interactions" % org["id"], json={"type": "note", "summary": "x", "channel": "phone"})
    assert r.json()["detail"] == "A note has no channel"


def test_old_clients_get_null_channels_everywhere(client, org):
    step, logged = _step(client, org), _log(client, org)
    assert step["channel"] is None and logged["channel"] is None
    assert _get_org(client, org)["steps"][0]["channel"] is None


def test_every_serialisation_carries_the_channel(client, org):
    client.patch("/api/orgs/%d" % org["id"], json={"status": "contacted", "updated_at": org["updated_at"]})
    bo = client.post("/api/orgs/%d/contacts" % org["id"], json={"name": "Bo", "email": "bo@example.com"}).json()
    today = datetime.date.today().isoformat()
    step = _step(client, org, channel="video", due=today, contact_ids=[bo["id"]])
    _step(client, org, "message", channel="slack")
    logged = _log(client, org, "meeting", channel="in_person", contact_ids=[bo["id"]])
    assert client.get("/api/steps/%d" % step["id"]).json()["channel"] == "video"
    assert [s["channel"] for s in _get_org(client, org)["steps"]] == ["video", "slack"]
    for path in ("orgs/%d/interactions" % org["id"], "contacts/%d/interactions" % bo["id"]):
        assert client.get("/api/" + path).json()[0]["channel"] == "in_person"
    for path in ("orgs/%d/timeline" % org["id"], "activity"):
        items = client.get("/api/" + path).json()
        assert [i["channel"] for i in items if i["kind"] == "interaction"] == ["in_person"]
    cal = client.get("/api/calendar", params={"from": today, "to": today}).json()
    assert {(i["kind"], i["channel"], i["title"]) for i in cal["items"]} == {
        ("next_step", "video", "Video call Bo"), ("interaction", "in_person", "In-person meeting Acme Studio")}
    assert [(i["channel"], i["title"]) for i in cal["undated"]] == [("slack", "Slack message Acme Studio")]
    assert [s["channel"] for s in client.get("/api/steps/upcoming").json()] == ["video", "slack"]
    export = client.get("/api/subject", params={"email": "bo@example.com"}).json()
    assert [(i["id"], i["channel"]) for i in export["interactions"]] == [(logged["id"], "in_person")]


@pytest.mark.parametrize("path,words", [("steps", "text"), ("interactions", "summary")])
def test_patch_sets_clears_and_follows_the_type(client, org, path, words):
    r = client.post("/api/orgs/%d/%s" % (org["id"], path), json={"type": "call", words: "x", "channel": "phone"}).json()

    def patch(**body):
        nonlocal r
        res = client.patch("/api/%s/%d" % (path, r["id"]), json=dict(body, updated_at=r["updated_at"]))
        if res.status_code == 200:
            r = res.json()
        return res

    assert patch(**{words: "y"}).json()["channel"] == "phone"
    assert patch(type="call").json()["channel"] == "phone"  # still fits
    assert patch(type="message").json()["channel"] is None  # does not, so it goes
    assert patch(channel="whatsapp").json()["channel"] == "whatsapp"
    res = patch(channel="video")
    assert res.status_code == 422 and "a message" in res.json()["detail"]
    assert patch(type="meeting", channel="whatsapp").status_code == 422
    assert patch(type="meeting", channel="in_person").json()["channel"] == "in_person"
    assert patch(channel=None).json()["channel"] is None


def test_the_next_step_channel_on_an_organisation(client):
    r = client.post("/api/orgs", json={"name": "Acme", "next_step": "Ring", "next_step_type": "call",
                                       "next_step_channel": "video"})
    assert r.status_code == 201, r.text
    o = r.json()

    def patch(**body):
        nonlocal o
        res = client.patch("/api/orgs/%d" % o["id"], json=dict(body, updated_at=o["updated_at"]))
        if res.status_code == 200:
            o = res.json()
        return res

    assert o["steps"][0]["channel"] == "video"
    assert patch(next_step="Ring them").json()["steps"][0]["channel"] == "video"
    assert patch(next_step_channel="phone").json()["steps"][0]["channel"] == "phone"
    assert patch(next_step_channel=None).json()["steps"][0]["channel"] is None
    assert patch(next_step_channel="sms").status_code == 422
    patch(next_step_channel="phone")
    assert patch(next_step_type="meeting").json()["steps"][0]["channel"] is None
    assert patch(next_step=None).json()["steps"] == []
    res = patch(next_step_channel="phone")
    assert res.json()["detail"] == "next_step_channel needs a next step or a due date"
    assert patch(next_step_channel=None).status_code == 200
    # A new step is a message unless typed.
    assert patch(next_step="Write", next_step_channel="linkedin").json()["steps"][0]["channel"] == "linkedin"


def test_a_refused_next_step_channel_writes_nothing(client):
    r = client.post("/api/orgs", json={"name": "Acme", "next_step": "Ring", "next_step_channel": "video"})
    assert r.status_code == 422
    assert client.get("/api/orgs").json() == []


@pytest.mark.parametrize("by_org", [False, True])
def test_ticking_carries_the_channel(client, org, by_org):
    step = _step(client, org, channel="video")
    if by_org:
        url, stamp = "/api/orgs/%d/next-step/done" % org["id"], _get_org(client, org)["updated_at"]
    else:
        url, stamp = "/api/steps/%d/done" % step["id"], step["updated_at"]
    assert client.post(url, json={"updated_at": stamp}).status_code == 200
    logged = client.get("/api/orgs/%d/interactions" % org["id"]).json()[0]
    assert (logged["type"], logged["channel"]) == ("call", "video")


@pytest.mark.parametrize("channel,stored", [("whatsapp", "whatsapp"), ("linkedin", "linkedin"), ("sms", None),
                                            ("slack", None), (None, "email")])
def test_a_suggestion_takes_the_steps_channel(client, org, channel, stored):
    client.post("/api/orgs/%d/contacts" % org["id"], json={"name": "Bo", "preferred_channel": "email"})
    _step(client, org, "message", channel=channel, due="2026-11-18")
    conn = connect(client.app.state.settings.db_path)
    ai = FakeAI()
    suggest.run(conn, lambda: ai, suggest.pick(conn, TODAY), TODAY)
    context = ai.calls[0][1]
    assert context["step"]["channel"] == channel
    assert conn.execute("SELECT channel FROM suggested_messages").fetchone()[0] == stored
    words = {"whatsapp": "WhatsApp message", "linkedin": "LinkedIn message", "sms": "text message",
             "slack": "Slack message", None: "message"}[channel]
    assert context["why"] == "Its planned %s step was due on 2026-11-18." % words
    conn.close()


def test_the_step_channel_overrides_the_ais_answer(client, org):
    class Stubborn(FakeAI):
        def suggest(self, context):
            out, usage = super().suggest(context)
            return dict(out, channel="phone"), usage

    _step(client, org, "message", channel="linkedin", due="2026-11-18")
    conn = connect(client.app.state.settings.db_path)
    suggest.run(conn, Stubborn, suggest.pick(conn, TODAY), TODAY)
    assert conn.execute("SELECT channel FROM suggested_messages").fetchone()[0] == "linkedin"
    conn.close()


def test_the_prompt_says_the_step_channel_wins():
    assert "wins over the person's preference" in SUGGEST_SYSTEM


@pytest.mark.parametrize("step_channel,own,logged", [
    ("sms", None, "sms"),             # the step's
    ("linkedin", "whatsapp", "linkedin"),
    (None, "whatsapp", "whatsapp"),   # the step says nothing, so the suggestion's
    (None, "phone", None),            # which does not fit a message
    (None, "email", None),
    (None, None, None)])
def test_a_message_marked_sent_is_logged_with_a_channel(client, org, step_channel, own, logged):
    step = _step(client, org, "message", channel=step_channel)
    conn = connect(client.app.state.settings.db_path)
    s = suggestions.add(conn, org["id"], {"text": "Hi", "channel": own, "step_id": step["id"]}, "u")
    conn.close()
    r = client.post("/api/suggestions/%d/sent" % s["id"], json={"updated_at": s["updated_at"]})
    assert r.status_code == 200, r.text
    assert client.get("/api/orgs/%d/interactions" % org["id"]).json()[0]["channel"] == logged


@pytest.mark.parametrize("own,logged", [("linkedin", "linkedin"), ("phone", None)])
def test_a_suggestion_whose_step_has_gone_logs_its_own_channel(client, org, own, logged):
    step = _step(client, org, "message", channel="slack")
    conn = connect(client.app.state.settings.db_path)
    s = suggestions.add(conn, org["id"], {"text": "Hi", "channel": own, "step_id": step["id"]}, "u")
    conn.close()
    assert client.delete("/api/steps/%d" % step["id"]).status_code == 204
    r = client.post("/api/suggestions/%d/sent" % s["id"], json={"updated_at": s["updated_at"]})
    assert r.status_code == 200, r.text
    assert client.get("/api/orgs/%d/interactions" % org["id"]).json()[0]["channel"] == logged
