"""The calendar feeds: what each holds, the iCalendar text, the secret addresses, and the links API."""

import datetime

import pytest

from binder import ics
from binder.repo import calfeeds
from tests.conftest import TEAM, WRITE

SECRET = "s" * 40
BASE = "http://testserver"


@pytest.fixture
def fclient(tmp_path):
    from fastapi.testclient import TestClient
    from binder.app import create_app
    from binder.config import load_settings
    env = {"BINDER_DB": str(tmp_path / "t.db"), "BINDER_WEB": str(tmp_path / "no-web"), "BINDER_AUTH": "header",
           "BINDER_OWNERS": "ana@example.com=Ana,rui@example.com=Rui", "BINDER_FEED_SECRET": SECRET}
    c = TestClient(create_app(load_settings(env), ai=None, bench=None))
    c.headers.update(WRITE)
    return c


def _org(c, name, kind="lead", owner="ana@example.com", status=None):
    r = c.post("/api/orgs", json={"name": name, "kind": kind, "owner_email": owner})
    assert r.status_code == 201, r.text
    o = r.json()
    if status:
        r = c.patch("/api/orgs/%d" % o["id"], json={"status": status, "updated_at": o["updated_at"]})
        assert r.status_code == 200, r.text
        o = r.json()
    return o


def _step(c, org, text, type_="message", due=None, **extra):
    body = dict({"text": text, "type": type_}, **extra)
    if due:
        body["due"] = due
    r = c.post("/api/orgs/%d/steps" % org["id"], json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _blank(c, step):
    """A step with a date and no words, as the organisation's own Next step date makes."""
    from binder.db import connect
    db = connect(c.app.state.settings.db_path)
    db.execute("UPDATE steps SET text = '' WHERE id = ?", (step["id"],))
    db.commit()
    db.close()


def _get(c, feed_id, headers=None):
    return c.get("/feeds/%s.ics" % calfeeds.token(SECRET, feed_id), headers=headers or {})


def _unfold(text):
    return text.replace("\r\n ", "")


def _events(text):
    return [dict(ln.split(":", 1) for ln in e.strip().split("\r\n") if ":" in ln) for e in
            _unfold(text).split("BEGIN:VEVENT\r\n")[1:]]


# --- the iCalendar text ---

def test_text_is_escaped():
    assert ics.escape("a, b; c\\d\ne") == "a\\, b\; c\\\\d\\ne"
    assert ics.escape("one\r\ntwo\x07") == "one\\ntwo"


def test_long_lines_fold_at_75_octets_without_splitting_a_character():
    line = "SUMMARY:" + "é" * 100 + "x" * 10
    parts = ics.fold(line)
    assert len(parts) > 1
    assert all(len(p.encode("utf-8")) <= 75 for p in parts)
    assert all(p.startswith(" ") for p in parts[1:])
    assert "".join([parts[0]] + [p[1:] for p in parts[1:]]) == line


def test_a_calendar_uses_crlf_and_names_itself():
    text = ics.calendar("Binder · Test", [ics.event("a@binder", "20261201T100000Z", "Hi", date="2026-12-31")])
    assert text.endswith("END:VCALENDAR\r\n")
    assert "\n" not in text.replace("\r\n", "")
    assert text.startswith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")
    assert "X-WR-CALNAME:Binder · Test\r\n" in text
    assert "REFRESH-INTERVAL;VALUE=DURATION:PT15M\r\n" in text and "X-PUBLISHED-TTL:PT15M\r\n" in text
    assert "DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n" in text


# --- addresses ---

def test_unset_secret_and_wrong_token_are_404_not_the_app(make_client, fclient):
    c = make_client()
    assert c.get("/feeds/%s.ics" % calfeeds.token(SECRET, "meetings")).status_code == 404
    for name in ("nope", calfeeds.token("other" * 8, "meetings"), "0" * 32):
        r = fclient.get("/feeds/%s.ics" % name)
        assert r.status_code == 404 and "<html" not in r.text.lower()


def test_a_feed_needs_no_sign_in_headers(fclient):
    anon = type(fclient)(fclient.app)
    r = anon.get("/feeds/%s.ics" % calfeeds.token(SECRET, "meetings"))
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/calendar")
    assert anon.get("/api/orgs").status_code == 401  # everything else stays behind the guard


def test_the_secret_must_be_long_enough(tmp_path):
    from binder.config import ConfigError, load_settings
    with pytest.raises(ConfigError):
        load_settings({"BINDER_FEED_SECRET": "short"})


# --- actions ---

def test_actions_hold_a_persons_open_non_meeting_dated_steps_on_any_kind(fclient):
    c = fclient
    lead = _org(c, "Acme", "lead")
    partner = _org(c, "Crate", "partner")
    theirs = _org(c, "Rui Co", "client", owner="rui@example.com")
    s1 = _step(c, lead, "Send the proposal", "email", "2026-12-10")
    s2 = _step(c, partner, "x", "call", "2026-12-11")
    _blank(c, s2)
    _step(c, lead, "No date", "message")
    _step(c, lead, "Workshop", "meeting", "2026-12-12")
    _step(c, theirs, "Rui's own", "message", "2026-12-13")
    r = _get(c, "actions:ana@example.com")
    assert r.status_code == 200
    ev = _events(r.text)
    assert [e["UID"] for e in ev] == ["step-%d@binder" % s1["id"], "step-%d@binder" % s2["id"]]
    assert ev[0]["SUMMARY"] == "Email Acme"
    assert ev[1]["SUMMARY"] == "Call Crate"  # no contacts: the organisation's name
    assert ev[0]["DTSTART;VALUE=DATE"] == "20261210" and ev[0]["DTEND;VALUE=DATE"] == "20261211"
    assert ev[0]["DESCRIPTION"] == "Send the proposal\\n%s/o/%s" % (BASE, lead["slug"])
    assert ev[1]["DESCRIPTION"] == "%s/o/%s" % (BASE, partner["slug"])
    assert "DTSTAMP" in ev[0]
    assert "X-WR-CALNAME:Binder · Actions · Ana\r\n" in r.text
    rui = _events(_get(c, "actions:rui@example.com").text)
    assert [e["SUMMARY"] for e in rui] == ["Message Rui Co"]


def test_actions_leave_out_the_steps_of_a_dropped_organisation(fclient):
    c = fclient
    live = _org(c, "Acme", "lead")
    gone = _org(c, "Gone", "lead", status="dropped")
    gone_partner = _org(c, "Crate", "partner", status="dropped")
    kept = _step(c, live, "Send", "email", "2026-12-10")
    _step(c, gone, "Chase", "email", "2026-12-10")
    _step(c, gone_partner, "Ring", "call", "2026-12-11")
    ev = _events(_get(c, "actions:ana@example.com").text)
    assert [e["UID"] for e in ev] == ["step-%d@binder" % kept["id"]]


def test_an_action_with_a_start_time_is_timed_and_one_without_stays_all_day(fclient):
    c = fclient
    lead = _org(c, "Acme", "lead")
    timed = _step(c, lead, "Ring", "call", "2026-07-10", start_time="14:30", duration_minutes=45)
    default = _step(c, lead, "Ring again", "call", "2026-12-10", start_time="09:00")
    plain = _step(c, lead, "Send", "email", "2026-12-11")
    ev = {e["UID"]: e for e in _events(_get(c, "actions:ana@example.com").text)}
    t = ev["step-%d@binder" % timed["id"]]
    assert (t["DTSTART"], t["DTEND"]) == ("20260710T133000Z", "20260710T141500Z")  # Lisbon summer time is UTC+1
    d = ev["step-%d@binder" % default["id"]]
    assert d["DTSTART"] == "20261210T090000Z" and "DTSTART;VALUE=DATE" not in d
    assert d["DTEND"] == (datetime.datetime(2026, 12, 10, 9) + datetime.timedelta(minutes=calfeeds.step_rows.DEFAULT_MINUTES)).strftime("%Y%m%dT%H%M%SZ")
    p = ev["step-%d@binder" % plain["id"]]
    assert p["DTSTART;VALUE=DATE"] == "20261211" and "DTSTART" not in p


def test_actions_hold_partner_and_referrer_meetings_but_not_lead_or_client_ones(fclient):
    c = fclient
    lead = _org(c, "Acme", "lead")
    client = _org(c, "Beta", "client")
    referrer = _org(c, "Ref Co", "referrer")
    partner = _org(c, "Crate", "partner")
    dropped = _org(c, "Gone", "partner", status="dropped")
    theirs = _org(c, "Rui Co", "partner", owner="rui@example.com")
    timed = _step(c, referrer, "Coffee", "meeting", "2026-12-10", start_time="12:30")
    plain = _step(c, partner, "Lunch", "meeting", "2026-12-11")
    lead_meeting = _step(c, lead, "Lead meeting", "meeting", "2026-12-12")
    client_meeting = _step(c, client, "Client meeting", "meeting", "2026-12-13")
    _step(c, dropped, "Dropped meeting", "meeting", "2026-12-14")
    _step(c, theirs, "Rui's meeting", "meeting", "2026-12-15")
    ev = {e["UID"]: e for e in _events(_get(c, "actions:ana@example.com").text)}
    assert set(ev) == {"step-%d@binder" % timed["id"], "step-%d@binder" % plain["id"]}
    t = ev["step-%d@binder" % timed["id"]]
    assert t["SUMMARY"].startswith("Meeting ") and t["DTSTART"] == "20261210T123000Z"
    p = ev["step-%d@binder" % plain["id"]]
    assert p["SUMMARY"].startswith("Meeting ") and p["DTSTART;VALUE=DATE"] == "20261211" and "DTSTART" not in p
    assert "step-%d@binder" % lead_meeting["id"] not in ev and "step-%d@binder" % client_meeting["id"] not in ev


# --- meetings ---

def test_meetings_hold_lead_and_client_meetings_only_in_the_window(fclient):
    c = fclient
    lead = _org(c, "Acme", "lead")
    client = _org(c, "Beta", "client")
    partner = _org(c, "Crate", "partner")
    today = datetime.date.today()
    inside = (today + datetime.timedelta(days=3)).isoformat()
    old = (today - datetime.timedelta(days=400)).isoformat()
    timed = _step(c, lead, "Kick-off, round 1", "meeting", inside, start_time="14:30", duration_minutes=45)
    untimed = _step(c, client, "x", "meeting", inside)
    _blank(c, untimed)
    _step(c, partner, "Partner lunch", "meeting", inside)
    _step(c, lead, "Ancient", "meeting", old)
    _step(c, lead, "A call", "call", inside)
    _step(c, lead, "No date", "meeting")
    logged = c.post("/api/orgs/%d/interactions" % client["id"],
                    json={"type": "meeting", "summary": "Agreed a pilot\nSecond line", "happened_at": "2026-12-01T09:30:00+00:00"}).json()
    c.post("/api/orgs/%d/interactions" % client["id"], json={"type": "call", "summary": "Not a meeting"})
    c.post("/api/orgs/%d/interactions" % partner["id"], json={"type": "meeting", "summary": "Partner meeting"})
    c.post("/api/orgs/%d/interactions" % lead["id"], json={"type": "meeting", "summary": "Too old",
                                                          "happened_at": "2020-01-01T09:00:00+00:00"})
    r = _get(c, "meetings")
    ev = {e["UID"]: e for e in _events(r.text)}
    assert set(ev) == {"step-%d@binder" % timed["id"], "step-%d@binder" % untimed["id"],
                       "interaction-%d@binder" % logged["id"]}
    t = ev["step-%d@binder" % timed["id"]]
    assert t["SUMMARY"] == "Meeting Acme" and "Kick-off\\, round 1" in t["DESCRIPTION"]
    zone = datetime.datetime.fromisoformat(inside + "T14:30:00").replace(tzinfo=__import__("zoneinfo").ZoneInfo("Europe/Lisbon"))
    assert t["DTSTART"] == zone.astimezone(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    assert t["DTEND"] == (zone + datetime.timedelta(minutes=45)).astimezone(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    u = ev["step-%d@binder" % untimed["id"]]
    assert u["SUMMARY"] == "Meeting Beta" and u["DTSTART;VALUE=DATE"] == inside.replace("-", "")
    lg = ev["interaction-%d@binder" % logged["id"]]
    assert (lg["DTSTART"], lg["DTEND"]) == ("20261201T093000Z", "20261201T100000Z")
    assert lg["SUMMARY"] == "Meeting Beta"
    assert "Second line" in lg["DESCRIPTION"] and "/o/%s" % client["slug"] in lg["DESCRIPTION"]
    assert "X-WR-CALNAME:Binder · Lead and client meetings\r\n" in r.text


def test_a_timed_meeting_follows_daylight_saving(fclient):
    c = fclient
    lead = _org(c, "Acme")
    far = datetime.date.today() + datetime.timedelta(days=20)
    winter = _step(c, lead, "Winter", "meeting", far.isoformat(), start_time="12:00")
    from binder.db import connect
    db = connect(c.app.state.settings.db_path)
    db.execute("UPDATE steps SET due = '2027-07-15' WHERE id = ?", (winter["id"],))
    db.execute("INSERT INTO steps(org_id,type,text,due,start_time,duration_minutes,created_at,updated_at,updated_by)"
               " VALUES (?,'meeting','Dec','2026-12-15','12:00',60,'2026-11-01T10:00:00.000000+00:00',"
               "'2026-11-01T10:00:00.000000+00:00','u')", (lead["id"],))
    db.commit()
    text = calfeeds.meetings(db, BASE, "Europe/Lisbon", today=datetime.date(2026, 11, 1))
    starts = sorted(e["DTSTART"] for e in _events(text))
    assert starts == ["20261215T120000Z", "20270715T110000Z"]  # UTC+0 in winter, UTC+1 in summer


# --- links ---

def test_meetings_leave_out_the_steps_of_a_dropped_organisation(fclient):
    c = fclient
    live = _org(c, "Acme", "lead")
    gone = _org(c, "Gone", "lead", status="dropped")
    when = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
    kept = _step(c, live, "Kick-off", "meeting", when)
    _step(c, gone, "Pitch", "meeting", when)
    ev = _events(_get(c, "meetings").text)
    assert [e["UID"] for e in ev] == ["step-%d@binder" % kept["id"]]


def test_links_give_the_caller_their_own_actions_address_and_the_shared_meetings_one(fclient):
    c = fclient
    ana = c.get("/api/feeds/links").json()
    rui_headers = dict(TEAM, **{"x-offdesk-email": "rui@example.com", "x-offdesk-name": "Rui"})
    rui = c.get("/api/feeds/links", headers=rui_headers).json()
    assert ana["enabled"] and ana["actions"] == "%s/feeds/%s.ics" % (BASE, calfeeds.token(SECRET, "actions:ana@example.com"))
    assert ana["meetings"] == rui["meetings"] == "%s/feeds/%s.ics" % (BASE, calfeeds.token(SECRET, "meetings"))
    assert rui["actions"] != ana["actions"]
    assert calfeeds.token(SECRET, "actions:rui@example.com") not in str(ana)
    for url in (ana["actions"], ana["meetings"]):
        assert c.get(url.replace(BASE, "")).status_code == 200


def test_links_need_the_sign_in_and_are_off_without_the_secret(fclient, make_client):
    assert type(fclient)(fclient.app).get("/api/feeds/links").status_code == 401
    off = make_client()
    off.headers.update(WRITE)
    assert off.get("/api/feeds/links").json() == {"enabled": False, "actions": None, "meetings": None}


# --- the public address ---

def test_links_and_record_urls_use_the_public_url_not_the_host(tmp_path):
    from fastapi.testclient import TestClient
    from binder.app import create_app
    from binder.config import load_settings
    env = {"BINDER_DB": str(tmp_path / "t.db"), "BINDER_WEB": str(tmp_path / "no-web"), "BINDER_AUTH": "header",
           "BINDER_OWNERS": "ana@example.com=Ana", "BINDER_FEED_SECRET": SECRET,
           "BINDER_PUBLIC_URL": "https://os.example.com/binder/"}
    c = TestClient(create_app(load_settings(env), ai=None, bench=None))
    c.headers.update(WRITE)
    forged = {"host": "evil.example.net", "x-forwarded-proto": "http"}
    links = c.get("/api/feeds/links", headers=forged).json()
    assert links["meetings"] == "https://os.example.com/binder/feeds/%s.ics" % calfeeds.token(SECRET, "meetings")
    assert links["actions"].startswith("https://os.example.com/binder/feeds/")
    org = _org(c, "Acme")
    _step(c, org, "Send it", "email", "2026-12-10")
    r = _get(c, "actions:ana@example.com", headers=forged)
    assert "\\nhttps://os.example.com/binder/o/%s\r\n" % org["slug"] in r.text
    assert "evil" not in r.text


def test_the_public_url_must_be_https_or_loopback():
    from binder.config import ConfigError, load_settings
    assert load_settings({"BINDER_PUBLIC_URL": "https://os.example.com/binder/"}).public_url == "https://os.example.com/binder"
    assert load_settings({"BINDER_PUBLIC_URL": "http://127.0.0.1:8770"}).public_url == "http://127.0.0.1:8770"
    assert load_settings({}).public_url == ""
    for bad in ("http://os.example.com", "os.example.com", "https://os.example.com/b?x=1"):
        with pytest.raises(ConfigError):
            load_settings({"BINDER_PUBLIC_URL": bad})


def test_a_title_names_the_first_attached_contact_else_the_primary_one_else_the_organisation(fclient):
    from binder.db import connect
    from binder.repo import steps as step_rows
    c = fclient
    org = _org(c, "Acme", "lead")
    step = _step(c, org, "Ring", "call", "2026-12-10")
    db = connect(c.app.state.settings.db_path)
    assert step_rows.title(db, "call", org["id"], step["id"]) == "Call Acme"
    primary = c.post("/api/orgs/%d/contacts" % org["id"], json={"name": "Pat Primary", "is_primary": True}).json()
    other = c.post("/api/orgs/%d/contacts" % org["id"], json={"name": "Sam Other"}).json()
    assert step_rows.title(db, "call", org["id"], step["id"]) == "Call Pat Primary"
    c.patch("/api/steps/%d" % step["id"], json={"updated_at": step["updated_at"], "contact_ids": [other["id"]]})
    assert step_rows.title(db, "message", org["id"], step["id"]) == "Message Sam Other"


# --- video calls ---

def _summaries(c, feed_id):
    return sorted(e["SUMMARY"] for e in _events(_get(c, feed_id).text))


def test_a_video_call_on_a_lead_is_a_meeting_and_phone_and_blank_calls_are_actions(fclient):
    lead, partner = _org(fclient, "Lead Co"), _org(fclient, "Partner Co", kind="partner")
    today = datetime.date.today().isoformat()
    made = {}
    for o in (lead, partner):
        for channel in ("video", "phone", None):
            made[(o["id"], channel)] = _step(fclient, o, "Ring", "call", due=today, channel=channel)
        for channel in ("video", "phone", None):
            r = fclient.post("/api/orgs/%d/interactions" % o["id"],
                             json={"type": "call", "summary": "Rang", "channel": channel})
            assert r.status_code == 201, r.text
    _step(fclient, lead, "Meet", "meeting", due=today, channel="in_person")
    actions = _summaries(fclient, calfeeds.actions_id("ana@example.com"))
    assert actions == sorted(["Phone call Lead Co", "Call Lead Co", "Video call Partner Co", "Phone call Partner Co",
                              "Call Partner Co"])
    meetings = _summaries(fclient, calfeeds.MEETINGS_ID)
    # the planned video call, the logged one and the planned meeting
    assert meetings == sorted(["Video call Lead Co", "Video call Lead Co", "In-person meeting Lead Co"])
    uids = {e["UID"] for e in _events(_get(fclient, calfeeds.MEETINGS_ID).text)}
    assert "step-%d@binder" % made[(lead["id"], "video")]["id"] in uids
    assert any(u.startswith("interaction-") for u in uids)
