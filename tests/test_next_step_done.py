from tests.conftest import TEAM


def _with_step(client, org, due="2026-11-20"):
    r = client.patch("/api/orgs/%d" % org["id"], json={
        "updated_at": org["updated_at"], "next_step": "Send the proposal", "next_step_due": due})
    assert r.status_code == 200, r.text
    return r.json()


def _done(client, org, updated_at=None):
    return client.post("/api/orgs/%d/next-step/done" % org["id"],
                       json={"updated_at": updated_at or org["updated_at"]})


def _logged(client, org):
    return client.get("/api/orgs/%d/interactions" % org["id"]).json()


def test_done_logs_a_note_and_clears_the_step(client, org):
    before = _with_step(client, org)
    r = _done(client, before, before["updated_at"])
    assert r.status_code == 200, r.text
    after = r.json()
    assert after["next_step"] is None and after["next_step_due"] is None
    assert after["updated_at"] > before["updated_at"]
    assert after["updated_by"] == "ana@example.com"
    (note,) = _logged(client, org)
    assert note["type"] == "note" and note["summary"] == "Done: Send the proposal"
    assert note["author_email"] == "ana@example.com"
    assert note["happened_at"] == after["updated_at"] == after["last_contact"]
    assert note["next_step"] is None and note["contact_ids"] == []


def test_done_is_authored_by_the_caller(client, org):
    before = _with_step(client, org, due=None)
    r = client.post("/api/orgs/%d/next-step/done" % org["id"], json={"updated_at": before["updated_at"]},
                    headers={"x-offdesk-email": "rui@example.com", "x-offdesk-name": "Rui"})
    assert r.status_code == 200, r.text
    assert r.json()["updated_by"] == "rui@example.com"
    assert _logged(client, org)[0]["author_email"] == "rui@example.com"


def test_stale_done_is_409_with_current_and_changes_nothing(client, org):
    before = _with_step(client, org)
    r = _done(client, before, org["updated_at"])
    assert r.status_code == 409
    assert r.json()["current"]["next_step"] == "Send the proposal"
    assert _logged(client, org) == []


def test_done_with_no_next_step_is_422(client, org):
    r = _done(client, org)
    assert r.status_code == 422
    assert r.json()["detail"] == "There is no next step to mark done"
    assert _logged(client, org) == []
    assert client.get("/api/orgs/%d" % org["id"]).json()["updated_at"] == org["updated_at"]


def test_done_on_an_unknown_organisation_is_404(client):
    assert client.post("/api/orgs/999/next-step/done", json={"updated_at": "x"}).status_code == 404


def test_done_needs_x_binder(make_client):
    r = make_client().post("/api/orgs/1/next-step/done", json={"updated_at": "x"}, headers=TEAM)
    assert r.status_code == 403


def test_a_failed_clear_leaves_no_note(client, org, monkeypatch):
    from binder.repo import orgs

    before = _with_step(client, org)

    def broken(*args):
        raise RuntimeError("disk full")

    monkeypatch.setattr(orgs, "clear_next_step", broken)
    try:
        _done(client, before, before["updated_at"])
    except RuntimeError:
        pass
    assert _logged(client, org) == []
    assert client.get("/api/orgs/%d" % org["id"]).json()["next_step"] == "Send the proposal"
