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
        ("2026-12-01", "next_step", "Bolt", None),
        ("2026-12-10", "next_step", "Acme Studio", None),
        ("2026-12-10", "next_step", "Dana Example", None),
        ("2026-12-10", "interaction", "Dana Example", "call"),
        ("2026-12-10", "interaction", "Dana Example", "email"),
        ("2026-12-10", "interaction", "Dana Example", "meeting"),
        ("2026-12-10", "interaction", "Dana Example", "note"),
        ("2026-12-31", "next_step", "Crate", None),
    ]
    assert feed["items"][0] == {
        "kind": "next_step", "id": bolt["id"], "date": "2026-12-01", "text": None, "type": None, "at": None,
        "updated_at": bolt["updated_at"], "org_id": bolt["id"], "org_name": "Bolt", "org_slug": bolt["slug"],
        "owner_email": None, "overdue": True, "start_time": None, "duration_minutes": None}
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
    assert {i["org_name"]: i["overdue"] for i in items} == {"%s %s" % (k, s): o for k, s, o in cases}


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


def test_calendar_lists_next_steps_with_no_date_whatever_the_range(client):
    _new(client, "zeta", next_step="Call back")
    first = _new(client, "Alpha", next_step="Write", owner_email="rui@example.com")
    _new(client, "Blank", next_step="   ")
    _new(client, "Nothing")
    _new(client, "Dated", next_step="Meet", next_step_due="2026-12-05")
    undated = feeds.calendar(_db(client), "2030-01-01", "2030-01-31")["undated"]
    assert [(u["org_name"], u["text"]) for u in undated] == [("Alpha", "Write"), ("zeta", "Call back")]
    assert undated[0] == {"org_id": first["id"], "org_name": "Alpha", "org_slug": first["slug"],
                          "owner_email": "rui@example.com", "text": "Write"}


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


def test_a_next_step_carries_the_updated_at_that_mark_done_takes(client):
    org = _new(client, "Acme Studio", next_step="Send the quote", next_step_due="2026-12-10")
    step = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", today="2026-12-03")["items"][0]
    assert step["updated_at"] == org["updated_at"]
    r = client.post("/api/orgs/%d/next-step/done" % org["id"], json={"updated_at": step["updated_at"]})
    assert r.status_code == 200, r.text
    after = feeds.calendar(_db(client), "2026-12-01", "2026-12-31", today="2026-12-03")["items"]
    assert [i["kind"] for i in after] == ["interaction"]
    stale = client.post("/api/orgs/%d/next-step/done" % org["id"], json={"updated_at": step["updated_at"]})
    assert stale.status_code == 409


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
