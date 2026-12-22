"""The suggestion runner: who it picks, that a run with nobody to write for never touches the AI, the cap, the stop at
the first AI failure, the usage row, the schedule window, the command line and the API."""

import datetime
import sqlite3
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


def _step(conn, org_id, due, type_="message", text="Follow up", contact_ids=()):
    """A planned step, and the record's next step to match, as the repo keeps them."""
    cur = conn.execute("INSERT INTO steps(org_id, type, text, due, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,'x')",
                       (org_id, type_, text, due, OLD, OLD))
    for c in contact_ids:
        conn.execute("INSERT INTO step_contacts VALUES (?, ?)", (cur.lastrowid, c))
    conn.execute("UPDATE organisations SET next_step = ?, next_step_due = ? WHERE id = ? AND next_step_due IS NULL", (text, due, org_id))
    return cur.lastrowid


def _age(conn, org_id, due=None, stamp=OLD):
    """Makes a record look as it did on `stamp`: created, changed and last logged then, with a message step due on `due`."""
    conn.execute("UPDATE organisations SET created_at = ?, updated_at = ?, next_step_due = NULL WHERE id = ?", (stamp, stamp, org_id))
    if due:
        _step(conn, org_id, due)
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
    step = _step(conn, c["id"], "2026-12-15")
    assert suggest.pick(conn, DAY) == []
    conn.execute("UPDATE steps SET due = '2026-12-14' WHERE id = ?", (step,))
    assert _ids(suggest.pick(conn, DAY)) == [c["id"]]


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
    bo = client.post("/api/orgs/%d/contacts" % o["id"], json={"name": "Bo Silva", "is_primary": True, "preferred_channel": "whatsapp", "preferred_language": "pt"}).json()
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
    assert sent["contacts"][0]["preferred_language"] == "pt"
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


def test_the_api_refuses_a_missing_record_no_ai_and_a_run_already_going(make_client):
    c = make_client(ai=FakeAI(), run_job=run_now)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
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
    assert c.post("/api/suggestions/run", json={"org_id": 999}).status_code == 404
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


# ---- a draft for every due step -------------------------------------------------------------------------------

def _org(client, name, kind="lead", status=None):
    o = client.post("/api/orgs", json={"name": name, "kind": kind}).json()
    if status:
        o = client.patch("/api/orgs/%d" % o["id"], json={"status": status, "updated_at": o["updated_at"]}).json()
    return o


def _draft(conn, client, picks, ai=None):
    ai = ai or FakeAI()
    return suggest.run(conn, lambda: ai, picks, DAY), ai


def test_a_due_step_is_picked_on_every_kind_and_status_that_is_not_closed(client):
    conn = _conn(client)
    open_ = [_org(client, "First stage", "lead"), _org(client, "Talking", "lead", "in_conversation"),
             _org(client, "Partner", "partner"), _org(client, "Partner paused", "partner", "paused"),
             _org(client, "Referrer", "referrer", "active"), _org(client, "Referrer paused", "referrer", "paused")]
    client_ = _org(client, "Client", "lead")
    client_ = client.patch("/api/orgs/%d" % client_["id"], json={"status": "won", "updated_at": client_["updated_at"]}).json()
    paused = client.patch("/api/orgs/%d" % client_["id"], json={"status": "paused", "updated_at": client_["updated_at"]}).json()
    open_ += [paused, _org(client, "Active client", "lead")]
    ac = open_[-1]
    ac = client.patch("/api/orgs/%d" % ac["id"], json={"status": "won", "updated_at": ac["updated_at"]}).json()
    open_[-1] = ac
    closed = [_org(client, "Lost", "lead", "lost"), _org(client, "Parked", "lead", "parked"), _org(client, "Dropped", "lead", "dropped"),
              _org(client, "Dropped partner", "partner", "dropped"), _org(client, "Dropped referrer", "referrer", "dropped")]
    past = _org(client, "Past", "lead")
    past = client.patch("/api/orgs/%d" % past["id"], json={"status": "won", "updated_at": past["updated_at"]}).json()
    past = client.patch("/api/orgs/%d" % past["id"], json={"status": "past", "updated_at": past["updated_at"]}).json()
    for o in open_ + closed + [past]:
        _step(conn, o["id"], "2026-12-14")
    assert sorted(_ids(suggest.pick(conn, DAY, cap=50))) == sorted(o["id"] for o in open_)


def test_only_message_and_email_steps_that_are_due_get_a_draft(client):
    o = _org(client, "Quiet", "lead", "in_conversation")
    conn = _conn(client)
    wanted = [_step(conn, o["id"], "2026-12-14", "message"), _step(conn, o["id"], "2026-12-01", "email")]
    for t in ("call", "meeting"):
        _step(conn, o["id"], "2026-12-01", t)
    _step(conn, o["id"], "2026-12-15", "message")  # tomorrow
    conn.execute("INSERT INTO steps(org_id, type, text, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,'x')",
                 (o["id"], "message", "No date", OLD, OLD))
    picks = suggest.pick(conn, DAY)
    assert [p["step_id"] for p in picks] == [wanted[1], wanted[0]]  # most overdue first
    assert "2026-12-01" in picks[0]["why"] and "email" in picks[0]["why"]


def test_every_due_step_of_a_record_gets_its_own_draft_for_its_own_step_and_contact(client):
    o = _org(client, "Acme", "lead", "in_conversation")
    ana = client.post("/api/orgs/%d/contacts" % o["id"], json={"name": "Ana Reis", "is_primary": True}).json()
    rui = client.post("/api/orgs/%d/contacts" % o["id"], json={"name": "Rui Dias"}).json()
    conn = _conn(client)
    s1 = _step(conn, o["id"], "2026-12-10", "email", "Send the quote", [rui["id"]])
    s2 = _step(conn, o["id"], "2026-12-12", "message", "Ask about the date")
    client.post("/api/orgs/%d/interactions" % o["id"], json={"type": "call", "channel": "video", "summary": "Demo"})
    out, ai = _draft(conn, client, suggest.pick(conn, DAY))
    assert (out["picked"], out["written"]) == (2, 2)
    assert [c[1]["step"]["text"] for c in ai.calls] == ["Send the quote", "Ask about the date"]
    assert [(i["type"], i["channel"]) for i in ai.calls[0][1]["recent_log"]] == [("call", "video")]
    assert ai.calls[0][1]["step"] == {"type": "email", "channel": None, "text": "Send the quote", "due": "2026-12-10", "contact_ids": [rui["id"]]}
    got = {m["step_id"]: m for m in suggestions.list_open(conn)}
    assert set(got) == {s1, s2}
    assert got[s1]["contact_id"] == rui["id"]  # the AI named the primary; the step is with Rui, so the draft is for Rui
    assert got[s2]["contact_id"] == ana["id"]  # no contact on the step: the AI's choice stands


def test_a_step_gets_one_draft_ever_even_after_it_is_dismissed_or_sent(client):
    o = _org(client, "Acme", "lead", "in_conversation")
    conn = _conn(client)
    s1, s2 = _step(conn, o["id"], "2026-12-10"), _step(conn, o["id"], "2026-12-11")
    _draft(conn, client, suggest.pick(conn, DAY))
    a, b = sorted(suggestions.list_open(conn), key=lambda m: m["step_id"])
    assert (a["step_id"], b["step_id"]) == (s1, s2)
    assert suggest.pick(conn, DAY) == []  # open
    suggestions.dismiss(conn, a["id"], a["updated_at"], "x")
    suggestions.mark_sent(conn, b["id"], b["updated_at"], "x")
    assert suggest.pick(conn, DAY) == []  # dismissed, sent, and nothing has changed since either
    client.post("/api/orgs/%d/interactions" % o["id"], json={"type": "call", "summary": "Rang", "happened_at": OLD})
    assert suggest.pick(conn, DAY) == []  # the record changed: the steps still have theirs
    with pytest.raises(Exception):
        suggestions.add(conn, o["id"], {"text": "again", "step_id": s1}, "x")  # the database refuses a second one too


def test_a_step_with_a_draft_open_does_not_hold_back_another_steps_draft(client):
    o = _org(client, "Acme", "lead", "in_conversation")
    conn = _conn(client)
    s1 = _step(conn, o["id"], "2026-12-10")
    _draft(conn, client, suggest.pick(conn, DAY))
    s2 = _step(conn, o["id"], "2026-12-14")
    assert [p["step_id"] for p in suggest.pick(conn, DAY)] == [s2]


def test_the_quiet_lead_nudge_is_as_it_was(client):
    first, talking = _org(client, "First", "lead"), _org(client, "Talking", "lead", "in_conversation")
    stepped = _org(client, "Stepped", "lead", "in_conversation")
    conn = _conn(client)
    for o in (first, talking, stepped):
        _age(conn, o["id"])
    _step(conn, stepped["id"], "2026-12-14", "call")  # a call is never drafted, so silence is still the reason
    assert _ids(suggest.pick(conn, DAY)) == [talking["id"], stepped["id"]]
    assert "Nothing has been logged" in suggest.pick(conn, DAY)[0]["why"]


def test_a_step_picked_and_then_deleted_or_ticked_is_skipped_without_stopping_the_run(client):
    o = _org(client, "Acme", "lead", "in_conversation")
    conn = _conn(client)
    gone, kept = _step(conn, o["id"], "2026-12-10"), _step(conn, o["id"], "2026-12-11")
    picks = suggest.pick(conn, DAY)
    conn.execute("DELETE FROM steps WHERE id = ?", (gone,))
    out, ai = _draft(conn, client, picks)
    assert (out["picked"], out["written"], out["error"], len(ai.calls)) == (2, 1, None, 1)
    assert [m["step_id"] for m in suggestions.list_open(conn)] == [kept]


def test_ticking_or_deleting_a_step_keeps_its_draft_and_clears_the_link(client):
    o = _org(client, "Acme", "lead", "in_conversation")
    conn = _conn(client)
    s1, s2 = _step(conn, o["id"], "2026-12-10"), _step(conn, o["id"], "2026-12-11")
    _draft(conn, client, suggest.pick(conn, DAY))
    conn.commit()
    assert client.delete("/api/steps/%d" % s1).status_code == 204
    r = client.post("/api/steps/%d/done" % s2, json={"updated_at": conn.execute("SELECT updated_at FROM steps WHERE id = ?", (s2,)).fetchone()[0]})
    assert r.status_code in (200, 201), r.text
    msgs = client.get("/api/orgs/%d/suggestions" % o["id"]).json()
    assert len(msgs) == 2 and [m["step_id"] for m in msgs] == [None, None]
    assert suggest.pick(conn, DAY) == []


def test_the_overview_shows_the_open_drafts_of_a_paused_record_and_hides_closed_ones(client):
    paused, closed = _org(client, "Paused", "partner", "paused"), _org(client, "Closed", "partner", "dropped")
    conn = _conn(client)
    for o in (paused, closed):
        suggestions.add(conn, o["id"], {"text": "Hi"}, "x")
    assert [m["org_name"] for m in client.get("/api/suggestions").json()] == ["Paused"]


def test_one_record_run_takes_partners_and_referrers_and_writes_its_due_steps(make_client):
    ai = FakeAI()
    c = make_client(ai=ai, run_job=run_now)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    conn = _conn(c)
    p, r = _org(c, "P", "partner"), _org(c, "R", "referrer")
    s1, s2 = _step(conn, p["id"], "2026-12-01"), _step(conn, p["id"], "2026-12-02")
    out = c.post("/api/suggestions/run", json={"org_id": p["id"]})
    assert (out.status_code, out.json()) == (202, {"picked": 2})
    assert sorted(m["step_id"] for m in c.get("/api/suggestions").json()) == [s1, s2]
    # a second ask: both steps have theirs and the record has open drafts, so it is refused and the AI is not called
    again = c.post("/api/suggestions/run", json={"org_id": p["id"]})
    assert again.status_code == 409 and "already has" in again.json()["detail"] and len(ai.calls) == 2
    # a referrer with no due step gets one draft for the record, as a lead does
    assert c.post("/api/suggestions/run", json={"org_id": r["id"]}).json() == {"picked": 1}
    assert c.post("/api/suggestions/run", json={"org_id": r["id"]}).status_code == 409
    # a new due step is written for even while older drafts are open
    s3 = _step(conn, p["id"], "2026-12-03")
    assert c.post("/api/suggestions/run", json={"org_id": p["id"]}).json() == {"picked": 1}
    assert s3 in [m["step_id"] for m in c.get("/api/suggestions").json()]
    assert tuple(conn.execute("SELECT picked, written FROM suggest_runs ORDER BY id DESC LIMIT 1").fetchone()) == (1, 1)


def test_the_cap_counts_drafts_not_records(client):
    o = _org(client, "Acme", "lead", "in_conversation")
    conn = _conn(client)
    ids = [_step(conn, o["id"], "2026-12-%02d" % (n + 1)) for n in range(5)]
    assert [p["step_id"] for p in suggest.pick(conn, DAY, cap=3)] == ids[:3]


def test_migration_022_links_drafts_and_keeps_every_row_on_a_populated_database(tmp_path, monkeypatch):
    from binder.db import MIGRATIONS as REAL, migrate
    mig = tmp_path / "migs21"
    mig.mkdir()
    for f in REAL.glob("*.sql"):
        if int(f.name[:3]) <= 21:
            (mig / f.name).write_text(f.read_text())
    monkeypatch.setattr("binder.db.MIGRATIONS", mig)
    path = str(tmp_path / "v21.db")
    conn = connect(path)
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 21
    for n in range(1, 6):
        conn.execute("INSERT INTO organisations(slug,name,kind,status,tags,created_at,updated_at,updated_by) "
                     "VALUES (?,?,'lead','contacted','[]',?,?,'u')", ("o%d" % n, "O%d" % n, OLD, OLD))
    conn.execute("INSERT INTO contacts(org_id,name,created_at,updated_at,updated_by) VALUES (1,'Bo',?,?,'u')", (OLD, OLD))
    due = "INSERT INTO steps(id,org_id,type,text,due,created_at,updated_at,updated_by) VALUES (?,?,?,?,?,?,?,'u')"
    conn.execute(due, (10, 1, "message", "A", "2026-11-20", OLD, OLD))  # due before its draft: covered
    conn.execute(due, (11, 2, "call", "B", "2026-11-20", OLD, OLD))  # a call: never covered
    conn.execute(due, (12, 3, "email", "C", "2026-12-20", OLD, OLD))  # due after the draft: not covered
    conn.execute(due, (13, 4, "message", "D", "2026-11-20", OLD, OLD))  # first step, covered by the record's latest draft
    conn.execute(due, (14, 4, "message", "E", "2026-11-25", OLD, OLD))  # second step: not the one the runner wrote for
    ins = ("INSERT INTO suggested_messages(id,org_id,contact_id,text,state,created_at,updated_at,updated_by) "
           "VALUES (?,?,?,?,?,?,?,'u')")
    stamp = "2026-12-01T09:00:00.000000+00:00"
    for i, (org, state) in enumerate([(1, "open"), (2, "open"), (3, "dismissed"), (4, "sent"), (4, "open"), (5, "sent")], 1):
        conn.execute(ins, (i, org, 1 if org == 1 else None, "Hi %d" % i, state, stamp, stamp))
    conn.commit()
    before = [tuple(r) for r in conn.execute("SELECT id, org_id, contact_id, text, state, created_at FROM suggested_messages ORDER BY id")]
    monkeypatch.undo()
    migrate(conn, path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] >= 22
    assert [tuple(r) for r in conn.execute("SELECT id, org_id, contact_id, text, state, created_at FROM suggested_messages ORDER BY id")] == before
    assert [tuple(r) for r in conn.execute("SELECT id, step_id FROM suggested_messages ORDER BY id")] == [
        (1, 10), (2, None), (3, None), (4, None), (5, 13), (6, None)]  # only a record's latest draft, only its first step
    # a step ticked or deleted lets go of its draft and keeps it
    conn.execute("DELETE FROM steps WHERE id = 10")
    assert conn.execute("SELECT step_id FROM suggested_messages WHERE id = 1").fetchone()[0] is None
    assert conn.execute("SELECT count(*) FROM suggested_messages").fetchone()[0] == 6
    with pytest.raises(sqlite3.IntegrityError):  # one draft per step, whatever its state
        conn.execute("INSERT INTO suggested_messages(org_id,text,step_id,created_at,updated_at,updated_by) VALUES (4,'dup',13,?,?,'u')",
                     (stamp, stamp))
    # the first run afterwards: step 13 is covered by its record's draft, 14 is not and gets one, 11 is a call, 12 is not due
    assert [p["step_id"] for p in suggest.pick(conn, DAY)] == [14]


def test_after_the_migration_a_due_step_an_older_draft_covers_gets_no_second_draft(client):
    # the same rule through the repo: an older draft linked to the record's first due step stops a repeat
    o = _org(client, "Acme", "lead", "in_conversation")
    conn = _conn(client)
    s1 = _step(conn, o["id"], "2026-12-10")
    old = suggestions.add(conn, o["id"], {"text": "Written before"}, "x")
    conn.execute("UPDATE suggested_messages SET step_id = ? WHERE id = ?", (s1, old["id"]))
    assert suggest.pick(conn, DAY) == []
    s2 = _step(conn, o["id"], "2026-12-11")
    assert [p["step_id"] for p in suggest.pick(conn, DAY)] == [s2]


def test_a_quiet_lead_with_an_overdue_call_or_a_closed_step_draft_still_gets_the_nudge(client):
    call, drafted = _org(client, "Call", "lead", "in_conversation"), _org(client, "Drafted", "lead", "in_conversation")
    conn = _conn(client)
    for o in (call, drafted):
        _age(conn, o["id"])
    _step(conn, call["id"], "2026-12-01", "call")
    s = _step(conn, drafted["id"], "2026-12-01", "message")
    m = suggestions.add(conn, drafted["id"], {"text": "Hi", "step_id": s}, "x")
    suggestions.dismiss(conn, m["id"], m["updated_at"], "x")
    conn.execute("UPDATE suggested_messages SET created_at = '2026-09-01T09:00:00.000000+00:00'")  # before the record last changed
    assert _ids(suggest.pick(conn, DAY)) == [call["id"], drafted["id"]]


def test_a_quiet_lead_with_an_undrafted_due_step_gets_only_the_steps_draft_even_past_the_cap(client):
    a, b = _org(client, "A", "lead", "in_conversation"), _org(client, "B", "lead", "in_conversation")
    conn = _conn(client)
    for o in (a, b):
        _age(conn, o["id"])
    sa = _step(conn, a["id"], "2026-12-01")
    sb = _step(conn, b["id"], "2026-12-02", "email")
    assert [(p["org_id"], p.get("step_id")) for p in suggest.pick(conn, DAY)] == [(a["id"], sa), (b["id"], sb)]
    # the cap leaves B's step for the next run, and B is not nudged meanwhile
    assert [(p["org_id"], p.get("step_id")) for p in suggest.pick(conn, DAY, cap=1)] == [(a["id"], sa)]


def test_a_quiet_lead_whose_due_steps_draft_is_open_gets_nothing_more(client):
    o = _org(client, "A", "lead", "in_conversation")
    conn = _conn(client)
    _age(conn, o["id"])
    s = _step(conn, o["id"], "2026-12-01")
    suggestions.add(conn, o["id"], {"text": "Hi", "step_id": s}, "x")
    assert suggest.pick(conn, DAY) == []


def test_a_one_record_run_refuses_closed_records_of_every_kind_and_takes_paused_ones(make_client):
    ai = FakeAI()
    c = make_client(ai=ai, run_job=run_now)
    c.headers.update({"x-offdesk-email": "ana@example.com", "x-offdesk-name": "Ana", "x-offdesk-teams": "offdesk", "x-binder": "1"})
    closed = [_org(c, "L1", "lead", "lost"), _org(c, "L2", "lead", "parked"), _org(c, "L3", "lead", "dropped"),
              _org(c, "P", "partner", "dropped"), _org(c, "R", "referrer", "dropped")]
    past = _org(c, "C", "lead")
    past = c.patch("/api/orgs/%d" % past["id"], json={"status": "won", "updated_at": past["updated_at"]}).json()
    past = c.patch("/api/orgs/%d" % past["id"], json={"status": "past", "updated_at": past["updated_at"]}).json()
    for o in closed + [past]:
        r = c.post("/api/suggestions/run", json={"org_id": o["id"]})
        assert r.status_code == 422 and "no message is suggested" in r.json()["detail"], (o["name"], r.text)
    assert ai.calls == [] and not suggest.LOCK.locked()
    for kind, status in (("partner", "paused"), ("referrer", "paused")):
        assert c.post("/api/suggestions/run", json={"org_id": _org(c, "x" + kind, kind, status)["id"]}).status_code == 202
    cl = _org(c, "Paused client", "lead")
    cl = c.patch("/api/orgs/%d" % cl["id"], json={"status": "won", "updated_at": cl["updated_at"]}).json()
    cl = c.patch("/api/orgs/%d" % cl["id"], json={"status": "paused", "updated_at": cl["updated_at"]}).json()
    assert c.post("/api/suggestions/run", json={"org_id": cl["id"]}).status_code == 202
