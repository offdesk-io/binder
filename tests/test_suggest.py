"""The suggestion runner: who it picks, that a run with nobody to write for never touches the AI, the cap, the stop at
the first AI failure, the usage row, the schedule window, the command line and the API."""

import datetime
import zoneinfo

import pytest

from binder import suggest
from binder.ai import AIError, FakeAI, Usage
from binder.db import connect
from binder.repo import suggestions
from tests.conftest import run_now

DAY = datetime.date(2026, 12, 14)  # a Monday
OLD = "2026-10-01T09:00:00.000000+00:00"


class Tripwire:
    """An AI that fails the test if anything touches it."""

    def __getattr__(self, name):
        raise AssertionError("the AI was used: %s" % name)


def _conn(client):
    return connect(client.app.state.settings.db_path)


def _lead(client, name, status="contacted", **extra):
    r = client.post("/api/orgs", json=dict({"name": name, "kind": "lead"}, **extra))
    assert r.status_code == 201, r.text
    o = r.json()
    if status != "lead":
        o = client.patch("/api/orgs/%d" % o["id"], json={"status": status, "updated_at": o["updated_at"]}).json()
    return o


def _age(conn, org_id, due=None, stamp=OLD):
    """Makes a record look as it did on `stamp`: created, changed and last logged then."""
    conn.execute("UPDATE organisations SET created_at = ?, updated_at = ?, next_step_due = ? WHERE id = ?", (stamp, stamp, due, org_id))
    conn.execute("UPDATE interactions SET happened_at = ?, created_at = ?, updated_at = ? WHERE org_id = ?", (stamp, stamp, stamp, org_id))


def _ids(picks):
    return [p["org_id"] for p in picks]


def test_a_quiet_lead_and_a_due_next_step_are_picked_due_first(client):
    quiet, due = _lead(client, "Quiet"), _lead(client, "Due")
    conn = _conn(client)
    _age(conn, quiet["id"])
    _age(conn, due["id"], due="2026-12-01", stamp="2026-12-10T09:00:00.000000+00:00")
    picks = suggest.pick(conn, DAY)
    assert _ids(picks) == [due["id"], quiet["id"]]
    assert "2026-12-01" in picks[0]["why"] and "2026-10-01" in picks[1]["why"]


def test_nobody_is_picked_who_is_new_talked_to_recently_in_the_wrong_stage_or_not_a_lead(client):
    fresh = _lead(client, "Fresh")  # created now: not quiet yet
    first = _lead(client, "First stage", status="lead")
    lost = _lead(client, "Lost", status="lost")
    partner = client.post("/api/orgs", json={"name": "Partner", "kind": "partner"}).json()
    won = _lead(client, "Won")
    client.patch("/api/orgs/%d" % won["id"], json={"status": "won", "updated_at": client.get("/api/orgs/%d" % won["id"]).json()["updated_at"]})
    conn = _conn(client)
    for o in (first, lost, partner):
        _age(conn, o["id"])
    assert _ids(suggest.pick(conn, DAY)) == []
    assert _ids(suggest.pick(conn, DAY + datetime.timedelta(days=60))) == [fresh["id"]]


def test_an_active_client_counts_only_with_a_due_next_step(client):
    c = _lead(client, "Client")
    c = client.patch("/api/orgs/%d" % c["id"], json={"status": "won", "updated_at": c["updated_at"]}).json()
    conn = _conn(client)
    _age(conn, c["id"])
    assert suggest.pick(conn, DAY) == []
    conn.execute("UPDATE organisations SET next_step_due = '2026-12-14' WHERE id = ?", (c["id"],))
    assert _ids(suggest.pick(conn, DAY)) == [c["id"]]
    conn.execute("UPDATE organisations SET next_step_due = '2026-12-15' WHERE id = ?", (c["id"],))
    assert suggest.pick(conn, DAY) == []


def test_a_suggested_record_is_left_alone_until_something_changes_on_it_even_when_dismissed(client):
    o = _lead(client, "Quiet")
    conn = _conn(client)
    _age(conn, o["id"])
    s = suggestions.add(conn, o["id"], {"text": "Hi"}, "x")
    assert suggest.pick(conn, DAY) == []
    suggestions.dismiss(conn, s["id"], s["updated_at"], "x")
    assert suggest.pick(conn, DAY) == []
    client.post("/api/orgs/%d/interactions" % o["id"], json={"type": "call", "summary": "Rang", "happened_at": OLD})
    assert _ids(suggest.pick(conn, DAY)) == [o["id"]]


def test_the_cap_keeps_the_most_overdue_first(client):
    conn = _conn(client)
    ids = []
    for n in range(4):
        o = _lead(client, "Lead %d" % n)
        _age(conn, o["id"], due="2026-12-0%d" % (n + 1), stamp="2026-12-0%dT09:00:00.000000+00:00" % (n + 1))
        ids.append(o["id"])
    assert _ids(suggest.pick(conn, DAY, cap=2)) == ids[:2]


def test_a_run_with_nobody_to_write_for_never_builds_or_calls_the_ai(client):
    conn = _conn(client)
    built = []

    def factory():
        built.append(1)
        return Tripwire()

    out = suggest.run(conn, factory, suggest.pick(conn, DAY), DAY)
    assert (out["picked"], out["written"], built) == (0, 0, [])
    row = conn.execute("SELECT picked, written, model, input_tokens, output_tokens FROM suggest_runs").fetchone()
    assert tuple(row) == (0, 0, None, 0, 0)


def test_a_run_writes_a_draft_per_pick_for_the_right_contact_and_logs_its_usage(client):
    o = _lead(client, "Quiet")
    bo = client.post("/api/orgs/%d/contacts" % o["id"], json={"name": "Bo Silva", "is_primary": True, "preferred_channel": "whatsapp"}).json()
    conn = _conn(client)
    _age(conn, o["id"])
    ai = FakeAI()
    out = suggest.run(conn, lambda: ai, suggest.pick(conn, DAY), DAY)
    assert (out["picked"], out["written"], out["error"]) == (1, 1, None)
    [m] = suggestions.list_open(conn)
    assert (m["text"], m["channel"], m["contact_id"], m["draft"], m["state"], m["updated_by"]) == (
        "Hi Bo, any news on Quiet?", "whatsapp", bo["id"], True, "open", "binder-suggest")
    sent = ai.calls[0][1]
    assert sent["organisation"]["name"] == "Quiet" and sent["contacts"][0]["preferred_channel"] == "whatsapp"
    assert "Nothing has been logged" in sent["why"]
    row = conn.execute("SELECT picked, written, model, input_tokens, output_tokens, by_email, error FROM suggest_runs").fetchone()
    assert tuple(row) == (1, 1, "fake", 100, 20, "binder-suggest", None)


def test_a_contact_the_ai_made_up_is_dropped_and_an_empty_message_is_not_written(client):
    o = _lead(client, "Quiet")
    conn = _conn(client)
    _age(conn, o["id"])

    class Odd:
        def __init__(self, out):
            self.out = out

        def suggest(self, context):
            return self.out, Usage("fake", 1, 1)

    out = suggest.run(conn, lambda: Odd({"message": "Hello", "channel": None, "reason": " ", "contact_id": 999}),
                      suggest.pick(conn, DAY), DAY)
    [m] = suggestions.list_open(conn)
    assert (out["written"], m["contact_id"], m["reason"]) == (1, None, None)
    out = suggest.run(conn, lambda: Odd({"message": "  ", "channel": None, "reason": "", "contact_id": None}),
                      [{"org_id": o["id"], "why": "x"}], DAY)
    assert out["written"] == 0 and len(suggestions.list_open(conn)) == 1


def test_the_first_ai_failure_stops_the_run_and_is_recorded_with_what_it_used(client):
    conn = _conn(client)
    for n in range(3):
        _age(conn, _lead(client, "Lead %d" % n)["id"])

    class Failing:
        calls = 0

        def suggest(self, context):
            Failing.calls += 1
            raise AIError("The AI service is busy.", Usage("fake", 7, 0))

    out = suggest.run(conn, lambda: Failing(), suggest.pick(conn, DAY), DAY)
    assert (Failing.calls, out["written"], out["error"]) == (1, 0, "The AI service is busy.")
    assert tuple(conn.execute("SELECT picked, written, input_tokens, error FROM suggest_runs").fetchone()) == (3, 0, 7, "The AI service is busy.")


def test_picks_with_no_ai_raise(client):
    o = _lead(client, "Quiet")
    conn = _conn(client)
    _age(conn, o["id"])
    with pytest.raises(suggest.AIOff):
        suggest.run(conn, lambda: None, suggest.pick(conn, DAY), DAY)


def test_the_window_is_weekdays_every_two_hours_from_8_to_18_in_the_teams_zone():
    lis = zoneinfo.ZoneInfo("Europe/Lisbon")

    def at(d, h):
        return datetime.datetime(2026, 12, d, h, 0, tzinfo=lis)

    mon, sat = 14, 12
    assert [h for h in range(24) if suggest.in_window(at(mon, h), "Europe/Lisbon")] == [8, 10, 12, 14, 16, 18]
    assert not any(suggest.in_window(at(sat, h), "Europe/Lisbon") for h in range(24))
    # the same instant is read in the zone given, not the server's
    assert suggest.in_window(datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc), "Europe/Lisbon")
    assert not suggest.in_window(datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc), "Asia/Tokyo")


def _env(tmp_path, **extra):
    return dict({"BINDER_DB": str(tmp_path / "t.db"), "BINDER_WEB": str(tmp_path / "w"), "BINDER_AI": "fake", "BINDER_TZ": "Europe/Lisbon"}, **extra)


def test_the_command_does_nothing_outside_its_window_and_force_overrides_it(tmp_path, make_client):
    c = make_client(ai=FakeAI())
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    o = _lead(c, "Quiet")
    conn = connect(str(tmp_path / "t.db"))
    _age(conn, o["id"])
    conn.close()
    env = _env(tmp_path)
    lis = zoneinfo.ZoneInfo("Europe/Lisbon")
    assert suggest.main([], env, datetime.datetime(2026, 12, 14, 9, 0, tzinfo=lis)) == 0  # 09:00 is not a run hour
    assert suggest.main([], env, datetime.datetime(2026, 12, 13, 10, 0, tzinfo=lis)) == 0  # a Sunday
    assert connect(str(tmp_path / "t.db")).execute("SELECT count(*) FROM suggested_messages").fetchone()[0] == 0
    assert suggest.main([], env, datetime.datetime(2026, 12, 14, 10, 0, tzinfo=lis)) == 0
    assert connect(str(tmp_path / "t.db")).execute("SELECT count(*) FROM suggested_messages").fetchone()[0] == 1
    # nothing changed since: another run writes nothing more
    assert suggest.main(["--force"], env) == 0
    assert connect(str(tmp_path / "t.db")).execute("SELECT count(*) FROM suggested_messages").fetchone()[0] == 1


def test_the_command_with_the_ai_off_fails_only_when_there_is_someone_to_write_for(tmp_path, make_client, capsys):
    c = make_client(ai=None)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    env = _env(tmp_path, BINDER_AI="off")
    assert suggest.main(["--force"], env) == 0
    o = _lead(c, "Quiet")
    conn = connect(str(tmp_path / "t.db"))
    _age(conn, o["id"])
    conn.close()
    assert suggest.main(["--force"], env) == 1
    assert "AI is not set up" in capsys.readouterr().err


def test_the_command_refuses_a_bad_setting(tmp_path, capsys):
    assert suggest.main(["--force"], _env(tmp_path, BINDER_AUTH="nope")) == 2


def test_the_api_runs_it_for_all_and_for_one_and_says_so_when_there_is_nobody(make_client):
    ai = FakeAI()
    c = make_client(ai=ai, run_job=run_now)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    empty = make_client(ai=Tripwire(), run_job=run_now)
    empty.headers.update(c.headers)
    r = empty.post("/api/suggestions/run", json={})
    assert (r.status_code, r.json()) == (200, {"picked": 0})
    o = _lead(c, "Quiet")
    conn = _conn(c)
    _age(conn, o["id"])
    r = c.post("/api/suggestions/run", json={})
    assert (r.status_code, r.json()) == (202, {"picked": 1})
    assert [m["org_id"] for m in c.get("/api/suggestions").json()] == [o["id"]]
    assert c.get("/api/suggestions").json()[0]["updated_by"] == "ana@example.com"
    # for one record the triggers and the "already suggested" rule are skipped, but not an open suggestion
    r = c.post("/api/suggestions/run", json={"org_id": o["id"]})
    assert r.status_code == 409 and "already has" in r.json()["detail"]
    assert len(ai.calls) == 1
    first = c.get("/api/suggestions").json()[0]
    c.post("/api/suggestions/%d/dismiss" % first["id"], json={"updated_at": first["updated_at"]})
    r = c.post("/api/suggestions/run", json={"org_id": o["id"]})
    assert (r.status_code, r.json()) == (202, {"picked": 1})
    assert len(c.get("/api/suggestions").json()) == 1
    assert [tuple(x) for x in conn.execute("SELECT org_id, picked, written FROM suggest_runs ORDER BY id")] == [(None, 0, 0), (None, 1, 1), (o["id"], 1, 1)]


def test_the_api_refuses_a_partner_a_missing_record_no_ai_and_a_run_already_going(make_client):
    c = make_client(ai=FakeAI(), run_job=run_now)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    partner = c.post("/api/orgs", json={"name": "P", "kind": "partner"}).json()
    assert c.post("/api/suggestions/run", json={"org_id": partner["id"]}).status_code == 422
    assert c.post("/api/suggestions/run", json={"org_id": 999}).status_code == 404
    assert c.post("/api/suggestions/run", json={"org_id": 1, "x": 1}).status_code == 422
    o = _lead(c, "Quiet")
    assert suggest.LOCK.acquire(blocking=False)
    try:
        assert c.post("/api/suggestions/run", json={"org_id": o["id"]}).status_code == 409
    finally:
        suggest.LOCK.release()
    off = make_client(ai=None, run_job=run_now)
    off.headers.update(c.headers)
    o2 = _lead(off, "Quiet")
    assert off.post("/api/suggestions/run", json={"org_id": o2["id"]}).status_code == 503


def test_the_fake_ai_suggest_records_its_call_and_fails_on_request():
    f = FakeAI(fail="No.")
    with pytest.raises(AIError):
        f.suggest({"organisation": {"name": "A"}})
    assert f.calls[0][0] == "suggest"


def test_a_record_deleted_mid_run_stops_the_run_and_still_records_it(client):
    conn = _conn(client)
    ids = [_lead(client, "Lead %d" % n)["id"] for n in range(2)]
    for i in ids:
        _age(conn, i)
    picks = suggest.pick(conn, DAY)
    conn.execute("DELETE FROM organisations WHERE id = ?", (picks[1]["org_id"],))  # gone after the first is written
    out = suggest.run(conn, lambda: FakeAI(), picks, DAY)
    assert (out["written"], out["input_tokens"]) == (1, 100) and "No organisation" in out["error"]
    assert tuple(conn.execute("SELECT picked, written, input_tokens, error FROM suggest_runs").fetchone()) == (2, 1, 100, out["error"])
    assert not conn.in_transaction


def test_a_failed_write_after_the_ai_answered_still_counts_its_tokens(client):
    o = _lead(client, "Quiet")
    conn = _conn(client)
    _age(conn, o["id"])

    class Answers:
        def suggest(self, context):
            return {"message": "Hello", "channel": None, "reason": None, "contact_id": None}, Usage("fake", 40, 5)

    def broken_add(*a, **k):
        conn.execute("BEGIN IMMEDIATE")  # left open, as a failing write would leave it
        raise RuntimeError("disk")

    orig = suggestions.add
    suggestions.add = broken_add
    try:
        out = suggest.run(conn, lambda: Answers(), suggest.pick(conn, DAY), DAY)
    finally:
        suggestions.add = orig
    assert (out["written"], out["input_tokens"], out["output_tokens"]) == (0, 40, 5)
    assert "see the server log" in out["error"]
    assert tuple(conn.execute("SELECT picked, written, input_tokens, output_tokens, error FROM suggest_runs").fetchone())[:4] == (1, 0, 40, 5)


def test_a_record_with_an_open_suggestion_is_not_picked_even_after_it_changes(client):
    o = _lead(client, "Quiet")
    conn = _conn(client)
    _age(conn, o["id"])
    s = suggestions.add(conn, o["id"], {"text": "Hi"}, "x")
    client.post("/api/orgs/%d/interactions" % o["id"], json={"type": "call", "summary": "Rang", "happened_at": OLD})
    conn.execute("UPDATE organisations SET next_step_due = '2026-12-01' WHERE id = ?", (o["id"],))
    assert suggest.pick(conn, DAY) == []
    suggestions.dismiss(conn, s["id"], s["updated_at"], "x")
    assert _ids(suggest.pick(conn, DAY)) == [o["id"]]


def test_the_run_lock_is_shared_with_other_processes_and_released_from_another_thread(tmp_path):
    import fcntl
    import threading
    db = str(tmp_path / "t.db")
    lock = suggest.RunLock(db)
    assert lock.acquire()
    assert not suggest.RunLock(db).acquire()  # the process lock is held
    t = threading.Thread(target=lock.release)
    t.start()
    t.join()
    lock.release()  # twice is harmless
    other = open(db + ".suggest.lock", "a")  # another process holds the file lock
    fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
    try:
        assert not suggest.RunLock(db).acquire()
        assert not suggest.LOCK.locked()  # a failed take leaves nothing held
    finally:
        other.close()
    again = suggest.RunLock(db)
    assert again.acquire()
    again.release()


def test_the_api_answers_409_while_another_process_holds_the_file_lock_and_gives_the_lock_back(make_client):
    import fcntl
    ai = FakeAI()
    c = make_client(ai=ai, run_job=run_now)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    o = _lead(c, "Quiet")
    path = c.app.state.settings.db_path + ".suggest.lock"
    other = open(path, "a")
    fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
    try:
        assert c.post("/api/suggestions/run", json={"org_id": o["id"]}).status_code == 409
        assert c.post("/api/suggestions/run", json={}).status_code == 409
    finally:
        other.close()
    assert ai.calls == [] and not suggest.LOCK.locked()
    assert c.post("/api/suggestions/run", json={"org_id": o["id"]}).status_code == 202
    assert not suggest.LOCK.locked()


def test_the_lock_is_released_on_every_api_path(make_client):
    c = make_client(ai=FakeAI(), run_job=run_now)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    partner = c.post("/api/orgs", json={"name": "P", "kind": "partner"}).json()
    assert c.post("/api/suggestions/run", json={"org_id": partner["id"]}).status_code == 422
    assert not suggest.LOCK.locked()
    assert c.post("/api/suggestions/run", json={}).status_code == 200  # nobody to write for
    assert not suggest.LOCK.locked()
    o = _lead(c, "Quiet")
    off = make_client(ai=None, run_job=run_now)
    off.headers.update(c.headers)
    assert off.post("/api/suggestions/run", json={"org_id": _lead(off, "Q2")["id"]}).status_code == 503
    assert not suggest.LOCK.locked()

    def refuses(job):
        raise RuntimeError("no thread")

    failing = make_client(ai=FakeAI(), run_job=refuses)
    failing.headers.update(c.headers)
    f = _lead(failing, "Q3")
    with pytest.raises(RuntimeError):
        failing.post("/api/suggestions/run", json={"org_id": f["id"]})
    assert not suggest.LOCK.locked()
    assert c.post("/api/suggestions/run", json={"org_id": o["id"]}).status_code == 202


def test_the_timer_skips_and_exits_0_while_the_file_lock_is_held(tmp_path, make_client, capsys):
    import fcntl
    c = make_client(ai=FakeAI())
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    o = _lead(c, "Quiet")
    conn = connect(str(tmp_path / "t.db"))
    _age(conn, o["id"])
    conn.close()
    other = open(str(tmp_path / "t.db") + ".suggest.lock", "a")
    fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
    try:
        assert suggest.main(["--force"], _env(tmp_path)) == 0
        assert "Skipped" in capsys.readouterr().err
    finally:
        other.close()
    assert connect(str(tmp_path / "t.db")).execute("SELECT count(*) FROM suggested_messages").fetchone()[0] == 0
    assert not suggest.LOCK.locked()
