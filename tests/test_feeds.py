from binder.repo import feeds

OLD = "2026-01-01T00:00:00.000000+00:00"


def db(client):
    from binder.db import connect
    return connect(client.app.state.settings.db_path)


def test_attention_reasons(client, org):
    conn = db(client)
    conn.execute("UPDATE organisations SET status = 'contacted' WHERE id = ?", (org["id"],))
    conn.execute("UPDATE organisations SET created_at = ?, next_step_due = '2026-01-05' WHERE id = ?", (OLD, org["id"]))
    conn.execute("UPDATE status_history SET at = ? WHERE org_id = ?", (OLD, org["id"]))
    fresh = client.post("/api/orgs", json={"name": "Fresh"}).json()
    items = feeds.attention(conn, today="2026-11-11")
    assert [(i["org"]["name"], sorted(i["reasons"])) for i in items] == [("Acme Studio", ["overdue", "quiet", "stuck"])]
    assert fresh["id"] not in [i["org"]["id"] for i in items]


def test_backlog_lead_is_never_listed_but_a_contacted_one_is(client, org):
    conn = db(client)
    conn.execute("UPDATE organisations SET created_at = ?, next_step_due = '2026-01-05' WHERE id = ?", (OLD, org["id"]))
    conn.execute("UPDATE status_history SET at = ? WHERE org_id = ?", (OLD, org["id"]))
    assert feeds.attention(conn, today="2026-11-11") == []
    conn.execute("UPDATE organisations SET status = 'contacted' WHERE id = ?", (org["id"],))
    items = feeds.attention(conn, today="2026-11-11")
    assert [(i["org"]["id"], sorted(i["reasons"])) for i in items] == [(org["id"], ["overdue", "quiet", "stuck"])]


def test_recent_interaction_clears_quiet(client, org):
    conn = db(client)
    conn.execute("UPDATE organisations SET status = 'contacted' WHERE id = ?", (org["id"],))
    conn.execute("UPDATE organisations SET created_at = ? WHERE id = ?", (OLD, org["id"]))
    client.post("/api/orgs/%d/interactions" % org["id"], json={"type": "call", "summary": "x", "happened_at": "2026-11-10T09:00:00+00:00"})
    items = feeds.attention(conn, today="2026-11-11")
    assert all("quiet" not in i["reasons"] for i in items)


def test_closed_leads_and_clients_only_overdue(client):
    c = client.post("/api/orgs", json={"name": "Client", "kind": "client"}).json()
    conn = db(client)
    conn.execute("UPDATE organisations SET created_at = ? WHERE id = ?", (OLD, c["id"]))
    conn.execute("UPDATE status_history SET at = ? WHERE org_id = ?", (OLD, c["id"]))
    assert feeds.attention(conn, today="2026-11-11") == []


def test_client_with_overdue_step_is_listed_for_overdue_only(client):
    c = client.post("/api/orgs", json={"name": "Client", "kind": "client", "next_step_due": "2026-11-01"}).json()
    items = feeds.attention(db(client), today="2026-11-11")
    assert [(i["org"]["id"], i["reasons"]) for i in items] == [(c["id"], ["overdue"])]


def test_a_lost_parked_or_dropped_record_is_never_listed_as_overdue(client):
    cases = [("lead", "contacted", True), ("lead", "lost", False), ("lead", "parked", False),
             ("lead", "dropped", False), ("client", "paused", True), ("client", "past", True),
             ("partner", "identified", True), ("partner", "paused", True), ("partner", "dropped", False),
             ("referrer", "identified", True)]
    for kind, status, _ in cases:
        r = client.post("/api/orgs", json={"name": "%s %s" % (kind, status), "kind": kind, "next_step_due": "2026-11-01"})
        org = r.json()
        if status != org["status"]:
            r = client.patch("/api/orgs/%d" % org["id"], json={"status": status, "updated_at": org["updated_at"]})
            assert r.status_code == 200, r.text
    items = feeds.attention(db(client), today="2026-11-11")
    assert {i["org"]["name"]: i["reasons"] for i in items} == {
        "%s %s" % (kind, status): ["overdue"] for kind, status, listed in cases if listed}


def test_quiet_boundary_is_by_day(client, org):
    conn = db(client)
    conn.execute("UPDATE organisations SET status = 'contacted' WHERE id = ?", (org["id"],))
    conn.execute("UPDATE organisations SET created_at = '2026-10-28T00:00:00.000000+00:00' WHERE id = ?", (org["id"],))
    # 14 days before 2026-11-11 is 2026-10-28T00:00: exactly on the cutoff is not yet quiet.
    assert feeds.attention(conn, today="2026-11-11") == []
    conn.execute("UPDATE organisations SET created_at = '2026-10-27T23:59:59.000000+00:00' WHERE id = ?", (org["id"],))
    assert [i["reasons"] for i in feeds.attention(conn, today="2026-11-11")] == [["quiet"]]


def test_attention_route(client, org):
    assert client.get("/api/attention").status_code == 200


def test_activity_feed(client, org):
    client.post("/api/orgs/%d/interactions" % org["id"], json={"type": "note", "summary": "Hello"})
    items = client.get("/api/activity").json()
    assert items[0]["kind"] == "interaction" and items[0]["org_name"] == "Acme Studio"
    assert items[0]["type"] == "note" and items[0]["summary"] == "Hello"
    assert items[1]["kind"] == "status" and items[1]["to_status"] == "lead"


def test_stuck_without_history_rows_falls_back_to_created_at(client, org):
    conn = db(client)
    conn.execute("UPDATE organisations SET status = 'contacted' WHERE id = ?", (org["id"],))
    conn.execute("UPDATE organisations SET created_at = ? WHERE id = ?", (OLD, org["id"]))
    conn.execute("DELETE FROM status_history WHERE org_id = ?", (org["id"],))
    items = feeds.attention(conn, today="2026-11-11")
    assert sorted(items[0]["reasons"]) == ["quiet", "stuck"]


def test_today_follows_the_configured_zone(client, monkeypatch):
    import datetime
    monkeypatch.setattr(feeds, "_now_utc", lambda: datetime.datetime(2026, 11, 11, 23, 30, tzinfo=datetime.timezone.utc))
    client.post("/api/orgs", json={"name": "Due", "kind": "client", "next_step_due": "2026-11-11"})
    conn = db(client)
    assert feeds.attention(conn, tz="Europe/Lisbon") == []
    assert [i["reasons"] for i in feeds.attention(conn, tz="Pacific/Auckland")] == [["overdue"]]  # already the 12th there


# Key people with no log in 90 days


def _key(client, org, name, **kw):
    r = client.post("/api/orgs/%d/contacts" % org["id"], json=dict(kw, name=name, connector=True))
    assert r.status_code == 201, r.text
    return r.json()


def _log(client, org, day, contact_ids=()):
    client.post("/api/orgs/%d/interactions" % org["id"], json={
        "type": "call", "summary": "x", "happened_at": day + "T10:00:00+00:00", "contact_ids": list(contact_ids)})


def _quiet_people(conn, today):
    return [(i["contact"]["name"], i["reasons"]) for i in feeds.attention(conn, today=today) if "contact" in i]


def test_a_key_person_is_quiet_after_90_days_without_a_log(client, org):
    conn = db(client)
    bea = _key(client, org, "Bea")
    _log(client, org, "2026-08-14", [bea["id"]])  # 89 days before 2026-11-11
    assert _quiet_people(conn, "2026-11-11") == []
    conn.execute("UPDATE interactions SET happened_at = '2026-08-12T10:00:00.000000+00:00'")  # 91 days
    assert _quiet_people(conn, "2026-11-11") == [("Bea", ["quiet_connector"])]


def test_a_key_person_never_logged_counts_from_when_they_were_added(client, org):
    conn = db(client)
    bea = _key(client, org, "Bea")
    conn.execute("UPDATE contacts SET created_at = '2026-08-14T10:00:00.000000+00:00' WHERE id = ?", (bea["id"],))
    assert _quiet_people(conn, "2026-11-11") == []
    conn.execute("UPDATE contacts SET created_at = '2026-08-12T10:00:00.000000+00:00' WHERE id = ?", (bea["id"],))
    assert _quiet_people(conn, "2026-11-11") == [("Bea", ["quiet_connector"])]


def test_quiet_key_people_come_after_organisations_a_to_z(client, org):
    conn = db(client)
    for name in ("Zed", "abe"):
        _key(client, org, name)
    conn.execute("UPDATE contacts SET created_at = ?", (OLD,))
    client.post("/api/orgs", json={"name": "Due", "kind": "client", "next_step_due": "2026-11-01"})
    items = feeds.attention(conn, today="2026-11-11")
    assert [i["org"]["name"] if "org" in i else i["contact"]["name"] for i in items][-2:] == ["abe", "Zed"]
    assert "org" in items[0]
    assert items[-1]["contact"]["org_slug"] == org["slug"]


def test_a_log_without_them_does_not_count(client, org):
    conn = db(client)
    _key(client, org, "Bea")
    conn.execute("UPDATE contacts SET created_at = ?", (OLD,))
    _log(client, org, "2026-11-10")
    assert _quiet_people(conn, "2026-11-11") == [("Bea", ["quiet_connector"])]


def test_a_referrers_person_is_nudged_only_while_the_referrer_is_active(client):
    conn = db(client)
    ref = client.post("/api/orgs", json={"name": "Rita Example", "kind": "referrer"}).json()
    conn.execute("UPDATE contacts SET created_at = ?", (OLD,))
    assert _quiet_people(conn, "2026-11-11") == []  # identified
    client.patch("/api/orgs/%d" % ref["id"], json={"updated_at": ref["updated_at"], "status": "active"})
    assert _quiet_people(conn, "2026-11-11") == [("Rita Example", ["quiet_connector"])]
    _log(client, ref, "2026-11-01")  # any log on the referrer is with them
    assert _quiet_people(conn, "2026-11-11") == []
    # With no next step overdue, the referrer itself is not among the organisation items.
    assert all("org" not in i for i in feeds.attention(conn, today="2026-11-11"))


def test_a_starred_person_at_an_inactive_referrer_still_counts(client):
    conn = db(client)
    ref = client.post("/api/orgs", json={"name": "Rita Example", "kind": "referrer"}).json()
    rita = client.get("/api/contacts/%d" % ref["person"]["contact_id"]).json()
    client.patch("/api/contacts/%d" % rita["id"], json={"updated_at": rita["updated_at"], "connector": True})
    conn.execute("UPDATE contacts SET created_at = ?", (OLD,))
    assert _quiet_people(conn, "2026-11-11") == [("Rita Example", ["quiet_connector"])]


def test_the_attention_route_returns_quiet_people(client, org):
    _key(client, org, "Bea")
    db(client).execute("UPDATE contacts SET created_at = ?", (OLD,))
    items = client.get("/api/attention").json()
    assert [i["contact"]["name"] for i in items if "contact" in i] == ["Bea"]


# Trends


def _new(client, name, kind="lead"):
    r = client.post("/api/orgs", json={"name": name, "kind": kind})
    assert r.status_code == 201, r.text
    return r.json()


def _move(client, org, **patch):
    current = client.get("/api/orgs/by-slug/%s" % org["slug"]).json()
    r = client.patch("/api/orgs/%d" % org["id"], json=dict(patch, updated_at=current["updated_at"]))
    assert r.status_code == 200, r.text


def _today_now():
    return feeds._today("Europe/Lisbon")


def _totals(conn):
    """The forward moves and wins recorded today."""
    out = feeds.trends(conn, since=_today_now())
    return {"won": sum(out["leads"]["won"]), "lead": sum(out["leads"]["forward"]),
            "partner": sum(out["introducers"]["partner"]), "referrer": sum(out["introducers"]["referrer"])}


def test_trends_of_nothing_are_zero_in_every_bucket(client):
    out = feeds.trends(db(client), since="2026-11-09", by="day", today="2026-11-11")
    assert out["buckets"] == ["2026-11-09", "2026-11-10", "2026-11-11"]
    assert out["leads"] == {"won": [0, 0, 0], "forward": [0, 0, 0]}
    assert out["introducers"] == {"partner": [0, 0, 0], "referrer": [0, 0, 0]}
    assert out["interactions"] == {k: [0, 0, 0] for k in ("total", "call", "email", "meeting", "message", "note")}


def test_trends_with_no_data_and_no_since_are_today(client):
    assert feeds.trends(db(client), today="2026-11-11")["buckets"] == ["2026-11-11"]


def test_trends_without_since_start_at_the_oldest_thing(client, org):
    conn = db(client)
    conn.execute("DELETE FROM status_history")
    _log(client, org, "2026-10-01")
    out = feeds.trends(conn, by="week", today="2026-10-14")
    assert out["buckets"] == ["2026-09-28", "2026-10-05", "2026-10-12"]
    assert out["interactions"]["call"] == [1, 0, 0]


def test_trends_weeks_start_on_monday_and_count_nothing_before_since_or_after_today(client, org):
    for day in ("2026-11-03", "2026-11-04", "2026-11-09", "2026-11-11", "2026-11-12"):
        _log(client, org, day)
    out = feeds.trends(db(client), since="2026-11-04", by="week", today="2026-11-11")
    assert out["buckets"] == ["2026-11-02", "2026-11-09"]
    assert out["interactions"]["total"] == [1, 2]


def test_trends_count_interactions_of_every_kind_by_type(client):
    ref = _new(client, "Rita Example", "referrer")
    lead = _new(client, "Acme")
    for target, type_ in ((ref, "call"), (lead, "email"), (lead, "email"), (lead, "meeting")):
        r = client.post("/api/orgs/%d/interactions" % target["id"],
                        json={"type": type_, "summary": "x", "happened_at": "2026-11-10T10:00:00+00:00"})
        assert r.status_code == 201, r.text
    out = feeds.trends(db(client), since="2026-11-10", today="2026-11-10")
    assert out["interactions"] == {"total": [4], "call": [1], "email": [2], "meeting": [1], "message": [0], "note": [0]}


def test_trends_days_are_days_in_the_configured_zone(client, org):
    client.post("/api/orgs/%d/interactions" % org["id"],
                json={"type": "note", "summary": "x", "happened_at": "2026-11-10T23:30:00+00:00"})
    conn = db(client)
    kw = dict(since="2026-11-10", today="2026-11-11")
    assert feeds.trends(conn, tz="Europe/Lisbon", **kw)["interactions"]["total"] == [1, 0]
    assert feeds.trends(conn, tz="Pacific/Auckland", **kw)["interactions"]["total"] == [0, 1]


def test_trends_count_forward_lead_moves_and_wins(client, org):
    conn = db(client)
    for status in ("contacted", "proposal_sent", "in_conversation", "lost", "contacted", "parked", "lead", "won"):
        _move(client, org, status=status)
    # lead to contacted, contacted to proposal_sent and lead to won. Backwards, lost, parked and reopening do not count.
    assert _totals(conn) == {"won": 1, "lead": 3, "partner": 0, "referrer": 0}
    # What the client does afterwards is no lead move.
    _move(client, org, status="paused")
    _move(client, org, status="past")
    assert _totals(conn) == {"won": 1, "lead": 3, "partner": 0, "referrer": 0}


def test_trends_count_a_record_won_once_per_bucket(client, org):
    conn = db(client)
    _move(client, org, status="won")
    conn.execute("INSERT INTO status_history(org_id, from_status, to_status, at, by_email) "
                 "SELECT org_id, from_status, to_status, at, by_email FROM status_history WHERE to_status = 'won'")
    assert _totals(conn)["won"] == 1


def test_trends_put_a_move_in_the_day_it_happened(client, org):
    conn = db(client)
    _move(client, org, status="contacted")
    conn.execute("UPDATE status_history SET at = '2026-11-01T10:00:00.000000+00:00' WHERE from_status IS NULL")
    conn.execute("UPDATE status_history SET at = '2026-11-10T10:00:00.000000+00:00' WHERE from_status = 'lead'")
    out = feeds.trends(conn, since="2026-11-09", today="2026-11-11")
    assert out["leads"]["forward"] == [0, 1, 0]


def test_trends_count_partner_and_referrer_moves_apart(client):
    partner = _new(client, "Partner Co", "partner")
    ref = _new(client, "Rita Example", "referrer")
    for status in ("contacted", "terms_sent", "active", "paused", "active"):
        _move(client, partner, status=status)
    for status in ("in_talks", "contacted", "active", "paused"):
        _move(client, ref, status=status)
    # Paused is never forward, and neither is coming back from it.
    assert _totals(db(client)) == {"won": 0, "lead": 0, "partner": 3, "referrer": 2}


def test_trends_do_not_count_a_change_of_kind(client):
    a = _new(client, "A")
    _move(client, a, status="contacted")  # one lead move
    _move(client, a, kind="partner", status="in_talks")  # a change of kind, though partners have both statuses
    _move(client, a, status="active")  # one partner move
    b = _new(client, "B", "client")
    _move(client, b, kind="partner", status="terms_sent")
    c = _new(client, "C", "partner")
    _move(client, c, kind="lead", status="contacted")
    assert _totals(db(client)) == {"won": 0, "lead": 1, "partner": 1, "referrer": 0}


def test_trends_tell_a_partner_becoming_a_client_from_a_partner_becoming_active(client):
    changed = _new(client, "Changed", "partner")
    _move(client, changed, status="contacted")  # one partner move
    _move(client, changed, kind="client")  # lands on active, which partners have too
    _move(client, changed, status="paused")
    assert _totals(db(client))["partner"] == 1
    activated = _new(client, "Activated", "partner")
    _move(client, activated, status="active")  # one partner move
    _move(client, activated, kind="client")
    assert _totals(db(client))["partner"] == 2


def test_trends_keep_a_partners_moves_after_it_becomes_a_lead(client):
    a = _new(client, "A", "partner")
    _move(client, a, status="contacted")
    _move(client, a, kind="lead")
    assert _totals(db(client))["partner"] == 1


def test_trends_count_a_move_with_no_history_before_it(client, org):
    conn = db(client)
    conn.execute("DELETE FROM status_history")
    _move(client, org, status="contacted")
    assert _totals(conn)["lead"] == 1


def test_trends_route(client, org):
    r = client.get("/api/trends?since=%s&by=week" % _today_now())
    assert r.status_code == 200
    assert r.json()["by"] == "week" and len(r.json()["buckets"]) == 1
    assert client.get("/api/trends").status_code == 200
    assert client.get("/api/trends?by=month").status_code == 422
    assert client.get("/api/trends?since=yesterday").status_code == 422


# Upcoming steps


def _step(client, org, text, due=None):
    r = client.post("/api/orgs/%d/steps" % org["id"], json={"text": text, "due": due})
    assert r.status_code == 201, r.text


def test_upcoming_steps_run_overdue_first_then_soonest_then_undated(client):
    a, b = _new(client, "Alpha"), _new(client, "Beta")
    _move(client, a, status="contacted")  # a lead still in the backlog is left out of the list
    _move(client, b, status="contacted")
    _step(client, a, "undated")
    _step(client, a, "later", "2999-01-02")
    _step(client, b, "past", "2000-01-01")
    _step(client, b, "soon", "2999-01-01")
    out = feeds.upcoming_steps(db(client), today="2026-12-08")
    assert [s["text"] for s in out] == ["past", "soon", "later", "undated"]
    assert out[0]["org_name"] == "Beta" and out[0]["org_slug"] == b["slug"] and out[0]["overdue"] is True
    assert [s["overdue"] for s in out[1:]] == [False, False, False]
    # the tick on the Overview sends this back, as the done route requires it
    assert all(s["updated_at"] for s in out)


def test_upcoming_steps_stop_at_the_limit_and_the_route_defaults_to_ten(client):
    o = _new(client, "Alpha")
    _move(client, o, status="contacted")
    for i in range(12):
        _step(client, o, "step %d" % i, "2999-01-%02d" % (i + 1))
    assert len(feeds.upcoming_steps(db(client), limit=3)) == 3
    r = client.get("/api/steps/upcoming")
    assert r.status_code == 200
    assert [s["text"] for s in r.json()] == ["step %d" % i for i in range(10)]


def test_steps_on_records_the_calendar_never_chases_are_left_out(client):
    live = _new(client, "Live")
    _move(client, live, status="contacted")
    _step(client, live, "kept", "2999-01-01")
    for name, status in (("Backlog", None), ("Lost", "lost"), ("Parked", "parked"), ("Dropped", "dropped")):
        o = _new(client, name)
        if status:
            _move(client, o, status=status)
        _step(client, o, "hidden " + name, "2000-01-01")
        _step(client, o, "hidden undated " + name)
    out = feeds.upcoming_steps(db(client), today="2026-12-08")
    assert [s["text"] for s in out] == ["kept"]


def test_upcoming_steps_leave_out_a_dropped_partner_and_keep_an_active_one(client):
    live = _new(client, "Live partner", kind="partner")
    _move(client, live, status="active")
    _step(client, live, "kept", "2999-01-01")
    gone = _new(client, "Gone partner", kind="partner")
    _move(client, gone, status="dropped")
    _step(client, gone, "hidden", "2000-01-01")
    out = feeds.upcoming_steps(db(client), today="2026-12-08")
    assert [s["text"] for s in out] == ["kept"]
