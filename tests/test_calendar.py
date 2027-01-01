import datetime
from datetime import timedelta

from binder.db import connect
from binder.repo import feeds


def _db(client):
    return connect(client.app.state.settings.db_path)


def _new(client, name, **extra):
    r = client.post("/api/orgs", json=dict(extra, name=name))
    assert r.status_code == 201, r.text
    return r.json()


def _log(client, org, at, kind="call", summary="Talked"):
    r = client.post("/api/orgs/%d/interactions" % org["id"],
                    json={"type": kind, "summary": summary, "happened_at": at})
    assert r.status_code == 201, r.text
    return r.json()


def test_calendar_holds_next_steps_and_interactions_of_every_kind_and_type(client):
    lead = _new(client, "Acme Studio", next_step="Send the quote", next_step_due="2026-12-10")
    bolt = _new(client, "Bolt", kind="client", next_step_due="2026-12-01", owner_email=None)
    partner = _new(client, "Crate", kind="partner", next_step="Lunch", next_step_due="2026-12-31")
    referrer = _new(client, "Dana Example", kind="referrer", next_step="Thank her", next_step_due="2026-12-10")
    logged = [_log(client, referrer, "2026-12-10T%d:00:00+00:00" % hour, kind)
              for hour, kind in enumerate(("call", "email", "meeting", "note"), start=10)]
    feed = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", today="2026-12-03")
    assert feed["today"] == "2026-12-03"
    assert [(i["date"], i["kind"], i["org_name"], i["type"]) for i in feed["items"]] == [
        ("2026-12-01", "next_step", "Bolt", "message"),
        ("2026-12-10", "next_step", "Acme Studio", "message"),
        ("2026-12-10", "next_step", "Dana Example", "message"),
        ("2026-12-10", "interaction", "Dana Example", "call"),
        ("2026-12-10", "interaction", "Dana Example", "email"),
        ("2026-12-10", "interaction", "Dana Example", "meeting"),
        ("2026-12-31", "next_step", "Crate", "message"),
    ]
    bolt_step = client.get("/api/orgs/%d" % bolt["id"]).json()["steps"][0]
    assert feed["items"][0] == {
        "kind": "next_step", "id": bolt_step["id"], "date": "2026-12-01", "text": "", "type": "message", "at": None,
        "updated_at": bolt_step["updated_at"], "org_id": bolt["id"], "org_name": "Bolt", "org_slug": bolt["slug"],
        "owner_email": None, "overdue": True, "start_time": None, "duration_minutes": None, "contact_ids": [],
        "title": "Message Bolt", "channel": None}
    call = feed["items"][3]
    assert call["text"] == "Talked" and call["at"] == "2026-12-10T10:00:00.000000+00:00"
    assert call["org_id"] == referrer["id"] and call["owner_email"] == "ana@example.com"
    assert call["updated_at"] == logged[0]["updated_at"]
    assert {lead["id"], partner["id"]} <= {i["org_id"] for i in feed["items"]}


def test_calendar_marks_a_past_next_step_overdue_unless_the_record_is_backlog_or_set_aside(client):
    cases = [("lead", "lead", False), ("lead", "contacted", True), ("lead", "in_conversation", True),
             ("lead", "proposal_sent", True), ("lead", "lost", False), ("lead", "parked", False),
             ("lead", "dropped", False), ("client", "active", True), ("client", "paused", True),
             ("client", "past", True), ("partner", "identified", True), ("partner", "paused", True),
             ("partner", "dropped", False), ("referrer", "identified", True)]
    for kind, status, _ in cases:
        org = _new(client, "%s %s" % (kind, status), kind=kind, next_step="Send", next_step_due="2026-12-02")
        if status != org["status"]:
            r = client.patch("/api/orgs/%d" % org["id"], json={"status": status, "updated_at": org["updated_at"]})
            assert r.status_code == 200, r.text
    items = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", today="2026-12-03")["items"]
    assert {i["org_name"]: i["overdue"] for i in items} == {"%s %s" % (k, s): o for k, s, o in cases
                                                                       if s != "dropped"}


def test_calendar_calls_nothing_overdue_on_or_after_today_and_never_an_interaction(client):
    org = _new(client, "Acme Studio", kind="client", next_step="Send", next_step_due="2026-12-03")
    _new(client, "Bolt", kind="client", next_step="Call", next_step_due="2026-12-04")
    _log(client, org, "2026-12-01T10:00:00+00:00")
    items = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", today="2026-12-03")["items"]
    assert [i["overdue"] for i in items] == [False, False, False]


def test_calendar_leaves_out_what_falls_outside_the_range(client):
    org = _new(client, "Acme Studio", next_step="Later", next_step_due="2027-01-01")
    _log(client, org, "2026-11-30T12:00:00+00:00")
    assert feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["items"] == []


def test_calendar_days_are_days_in_the_configured_zone(client):
    org = _new(client, "Acme Studio")
    _log(client, org, "2026-11-30T23:30:00+00:00", summary="first")
    _log(client, org, "2026-12-31T23:30:00+00:00", summary="after")
    # Auckland is 13 hours ahead in December: the first is on 1 December there, the second on 1 January.
    there = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", tz="Pacific/Auckland")["items"]
    assert [(i["date"], i["text"]) for i in there] == [("2026-12-01", "first")]
    utc = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", tz="UTC")["items"]
    assert [(i["date"], i["text"]) for i in utc] == [("2026-12-31", "after")]


def test_calendar_lists_every_step_with_no_date_whatever_the_range(client):
    _new(client, "zeta", next_step="Call back")
    first = _new(client, "Alpha", next_step="Write", owner_email="rui@example.com")
    extra = client.post("/api/orgs/%d/steps" % first["id"], json={"text": "Also this", "type": "email"}).json()
    _new(client, "Nothing")
    _new(client, "Dated", next_step="Meet", next_step_due="2026-12-05")
    undated = feeds.calendar(_db(client), "2030-01-01", "2030-01-31")["undated"]
    assert [(u["org_name"], u["text"]) for u in undated] == [("Alpha", "Write"), ("Alpha", "Also this"), ("zeta", "Call back")]
    assert undated[1] == {"org_id": first["id"], "org_name": "Alpha", "org_slug": first["slug"],
                          "owner_email": "rui@example.com", "id": extra["id"], "type": "email", "text": "Also this",
                          "updated_at": extra["updated_at"], "contact_ids": [], "title": "Email Alpha", "channel": None}


def test_calendar_has_one_item_per_step_with_its_own_type_time_and_people(client):
    org = _new(client, "Acme Studio")
    bo = client.post("/api/orgs/%d/contacts" % org["id"], json={"name": "Bo"}).json()
    one = client.post("/api/orgs/%d/steps" % org["id"], json={
        "text": "Workshop", "type": "meeting", "due": "2026-12-10", "start_time": "14:30", "duration_minutes": 45,
        "contact_ids": [bo["id"]]}).json()
    two = client.post("/api/orgs/%d/steps" % org["id"], json={"text": "Send notes", "type": "email", "due": "2026-12-10"}).json()
    items = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", today="2026-12-03")["items"]
    assert [(i["id"], i["type"], i["text"], i["start_time"], i["duration_minutes"], i["contact_ids"]) for i in items] == [
        (two["id"], "email", "Send notes", None, None, []),
        (one["id"], "meeting", "Workshop", "14:30", 45, [bo["id"]])]
    assert items[1]["updated_at"] == one["updated_at"]


def test_calendar_route(client):
    _new(client, "Acme Studio", next_step="Send", next_step_due="2026-12-10")
    r = client.get("/api/calendar?from=2026-12-01&to=2026-12-31")
    assert r.status_code == 200, r.text
    assert sorted(r.json()) == ["items", "today", "undated"]
    assert [i["date"] for i in r.json()["items"]] == ["2026-12-10"]


def test_calendar_route_refuses_a_bad_range(client):
    for query in ("", "?from=2026-12-01", "?from=nope&to=2026-12-31", "?from=2026-12-02&to=2026-12-01",
                  "?from=2026-01-01&to=2027-01-02", "?from=9999-12-01&to=9999-12-31", "?from=0001-01-01&to=0001-01-31"):
        assert client.get("/api/calendar" + query).status_code == 422, query
    assert client.get("/api/calendar?from=2028-01-01&to=2028-12-31").status_code == 200  # a whole leap year


def test_calendar_needs_sign_in(make_client):
    assert make_client().get("/api/calendar?from=2026-12-01&to=2026-12-31").status_code == 401


def test_a_next_step_carries_the_updated_at_that_the_steps_own_routes_take(client):
    org = _new(client, "Acme Studio")
    made = client.post("/api/orgs/%d/steps" % org["id"], json={"text": "Send the quote", "due": "2026-12-10"}).json()
    step = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", today="2026-12-03")["items"][0]
    assert (step["id"], step["updated_at"]) == (made["id"], made["updated_at"])
    moved = client.patch("/api/steps/%d" % step["id"], json={"due": "2026-12-12", "updated_at": step["updated_at"]})
    assert moved.status_code == 200, moved.text
    assert feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["items"][0]["date"] == "2026-12-12"
    stale = client.post("/api/steps/%d/done" % step["id"], json={"updated_at": step["updated_at"]})
    assert stale.status_code == 409
    fresh = feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["items"][0]
    done = client.post("/api/steps/%d/done" % step["id"], json={"updated_at": fresh["updated_at"]})
    assert done.status_code == 200, done.text
    december = feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["items"]
    assert "next_step" not in [i["kind"] for i in december]
    today = datetime.date.fromisoformat(feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["today"])
    around = feeds.calendar(_db(client), (today - timedelta(days=1)).isoformat(),
                            (today + timedelta(days=1)).isoformat())["items"]
    assert [i["kind"] for i in around] == ["interaction"]


def test_an_interactions_updated_at_moves_it_to_another_day_and_keeps_its_time(client):
    org = _new(client, "Acme Studio")
    call = _log(client, org, "2026-12-10T10:30:00+00:00")
    item = feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["items"][0]
    moved = client.patch("/api/interactions/%d" % item["id"],
                         json={"happened_at": "2026-12-14T10:30:00+00:00", "updated_at": item["updated_at"]})
    assert moved.status_code == 200, moved.text
    after = feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["items"][0]
    assert (after["date"], after["at"]) == ("2026-12-14", "2026-12-14T10:30:00.000000+00:00")
    stale = client.patch("/api/interactions/%d" % call["id"],
                         json={"happened_at": "2026-12-15T10:30:00+00:00", "updated_at": item["updated_at"]})
    assert stale.status_code == 409


def test_calendar_leaves_out_the_next_steps_of_a_dropped_organisation_and_keeps_its_past(client):
    live = _new(client, "Live", next_step="Call", next_step_due="2026-12-05")
    _new(client, "Live undated", next_step="Write")
    for kind in ("lead", "partner"):
        gone = _new(client, "Gone " + kind, kind=kind, next_step="Chase", next_step_due="2026-12-05")
        for text, due in (("Second", "2026-12-06"), ("Undated too", None)):
            r = client.post("/api/orgs/%d/steps" % gone["id"], json={"text": text, "due": due})
            assert r.status_code == 201, r.text
        _new(client, "Gone undated " + kind, kind=kind, next_step="Later")
    db = _db(client)
    db.execute("UPDATE organisations SET status = 'dropped' WHERE name LIKE 'Gone%'")
    db.commit()
    cal = feeds.calendar(db, "2026-12-01", "2026-12-31", today="2026-12-08")
    assert ([i["org_name"] for i in cal["items"]], [u["org_name"] for u in cal["undated"]]) == (
        ["Live"], ["Live undated"])


def test_a_logged_note_stays_off_the_calendar_and_a_logged_call_on_the_same_day_does_not(client):
    org = _new(client, "Acme Studio")
    _log(client, org, "2026-12-10T10:00:00+00:00", kind="note", summary="Jotted")
    _log(client, org, "2026-12-10T11:00:00+00:00", kind="call", summary="Talked")
    items = feeds.calendar(_db(client), "2026-12-01", "2026-12-31")["items"]
    assert [(i["kind"], i["type"], i["text"]) for i in items] == [("interaction", "call", "Talked")]
