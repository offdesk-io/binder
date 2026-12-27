"""The order of the cards on the board: POST /api/orgs/{id}/move saves a card's stage and place together, and
GET /api/orgs?sort=board gives the order back."""

import pytest

from binder.db import connect

ROW = "SELECT * FROM organisations WHERE id = ?"


@pytest.fixture
def add(client):
    def _add(*names, **extra):
        out = []
        for name in reversed(names):  # a new card goes on top, so these end up in the order given
            r = client.post("/api/orgs", json=dict({"name": name}, **extra))
            assert r.status_code == 201, r.text
            out.insert(0, r.json())
        return out
    return _add


@pytest.fixture
def db(client):
    return connect(client.app.state.settings.db_path)


def column(client, status="lead", kind="lead"):
    return "".join(o["name"] for o in client.get("/api/orgs", params={"kind": kind, "status": status, "sort": "board"}).json())


def move(client, org, status=None, **body):
    return client.post("/api/orgs/%d/move" % org["id"],
                       json=dict({"updated_at": org["updated_at"], "status": status or org["status"]}, **body))


def test_a_new_card_goes_on_top_of_its_column(client, add):
    add("B", "C")
    add("X", status="contacted")
    add("A")
    assert (column(client), column(client, "contacted")) == ("ABC", "X")


@pytest.mark.parametrize("moved, before, after, landed", [
    ("A", "D", "C", "BCAD"), ("D", "A", None, "DABC"), ("A", None, "D", "BCDA"), ("C", "B", "A", "ACBD"),
    ("B", "C", "A", "ABCD"),
])
def test_a_new_place_in_the_same_stage_changes_only_the_order(client, add, db, moved, before, after, landed):
    orgs = {o["name"]: o for o in add("A", "B", "C", "D")}
    dump = lambda: [{k: v for k, v in dict(r).items() if k != "board_position"}
                    for t in ("organisations", "status_history", "search") for r in db.execute("SELECT rowid, * FROM %s" % t)]
    was = dump()
    r = move(client, orgs[moved], before=orgs[before]["id"] if before else None, after=orgs[after]["id"] if after else None)
    assert r.status_code == 200 and r.json() == orgs[moved]
    assert column(client) == landed
    assert dump() == was


def test_a_new_place_does_not_need_the_newest_copy(client, add):
    a, b = add("A", "B")
    client.patch("/api/orgs/%d" % a["id"], json={"updated_at": a["updated_at"], "location": "Porto"})
    r = move(client, a, after=b["id"])
    assert r.status_code == 200 and r.json()["location"] == "Porto"
    assert column(client) == "BA"


def test_a_new_stage_and_place_are_saved_together(client, add, db):
    [a] = add("A")
    x, y, z = add("X", "Y", "Z", status="contacted")
    r = move(client, a, "contacted", before=y["id"], after=x["id"])
    assert r.status_code == 200 and r.json()["status"] == "contacted"
    assert r.json()["updated_at"] > a["updated_at"] and r.json()["updated_by"] == "ana@example.com"
    assert (column(client), column(client, "contacted")) == ("", "XAYZ")
    assert [(h["from_status"], h["to_status"]) for h in client.get("/api/orgs/%d/status-history" % a["id"]).json()] == [
        ("lead", "contacted"), (None, "lead")]
    for o in (x, y, z):  # the cards that made room have not changed
        assert client.get("/api/orgs/%d" % o["id"]).json() == o


def test_a_new_stage_on_an_old_copy_is_refused_and_nothing_moves(client, add, db):
    [a] = add("A")
    x, y = add("X", "Y", status="contacted")
    client.patch("/api/orgs/%d" % a["id"], json={"updated_at": a["updated_at"], "location": "Porto"})
    was = [tuple(r) for r in db.execute("SELECT * FROM organisations")]
    r = move(client, a, "contacted", before=y["id"])
    assert r.status_code == 409 and r.json()["current"]["location"] == "Porto"
    assert [tuple(r) for r in db.execute("SELECT * FROM organisations")] == was


def test_a_place_that_fails_to_save_takes_the_stage_back(client, add, db, monkeypatch):
    [a] = add("A")
    [x] = add("X", status="contacted")

    def fail(*args):
        raise RuntimeError("no")
    monkeypatch.setattr("binder.repo.orgs._put_beside", fail)
    with pytest.raises(RuntimeError):
        move(client, a, "contacted", before=x["id"])
    assert client.get("/api/orgs/%d" % a["id"]).json() == a
    assert len(client.get("/api/orgs/%d/status-history" % a["id"]).json()) == 1


def test_a_neighbour_that_has_gone_leaves_the_other_to_go_by(client, add):
    a, b, c, d = add("A", "B", "C", "D")
    move(client, c, "contacted")
    assert move(client, a, before=c["id"], after=b["id"]).status_code == 200
    assert column(client) == "BAD"
    client.delete("/api/orgs/%d" % b["id"])
    assert move(client, d, before=a["id"], after=b["id"]).status_code == 200
    assert column(client) == "DA"


def test_with_no_neighbour_left_a_card_stays_put_or_tops_its_new_stage(client, add):
    a, b = add("A", "B")
    x, y = add("X", "Y", status="contacted")
    for before, after in ((x["id"], y["id"]), (999, 10 ** 30), (b["id"], None), (None, None)):
        assert move(client, b, before=before, after=after).status_code == 200
        assert column(client) == "AB"
    assert move(client, b, "contacted", before=a["id"], after=999).status_code == 200
    assert column(client, "contacted") == "BXY"


def test_a_stage_changed_anywhere_else_goes_on_top(client, add):
    a, b = add("A", "B")
    add("X", "Y", status="contacted")
    patch = lambda o, **body: client.patch("/api/orgs/%d" % o["id"], json=dict(body, updated_at=o["updated_at"])).json()
    a = patch(a, status="contacted")
    assert column(client, "contacted") == "AXY"
    b = patch(b, location="Porto")  # a save that keeps the stage keeps the place
    a = patch(a, location="Porto", next_step="Call", next_step_due="2026-12-01")
    move(client, a, after=client.get("/api/orgs?status=contacted&sort=board").json()[-1]["id"])
    a = client.get("/api/orgs/%d" % a["id"]).json()
    patch(a, location="Braga")
    assert column(client, "contacted") == "XYA"
    add("P", kind="partner", status="contacted")
    patch(client.get("/api/orgs/%d" % a["id"]).json(), kind="partner", status="contacted")
    assert column(client, "contacted", "partner") == "AP"


def test_each_kind_has_its_own_columns(client, add):
    add("A", "B", status="contacted")
    p, q = add("P", "Q", kind="partner", status="contacted")
    add("R", "S", kind="referrer", status="contacted")
    move(client, p, after=q["id"])
    assert [column(client, "contacted", k) for k in ("lead", "partner", "referrer")] == ["AB", "QP", "RS"]


def test_won_stays_newest_first_and_takes_no_place(client, add):
    a, b, c = add("A", "B", "C")
    won = [move(client, o, "won").json() for o in (a, b)]
    assert all((o["kind"], o["status"]) == ("client", "active") and o["won_at"] for o in won)
    move(client, c, "won", after=a["id"])
    names = lambda: "".join(o["name"] for o in client.get("/api/orgs?kind=client&won=true").json())
    assert names() == "CBA"
    assert move(client, won[0], before=c["id"]).status_code == 200
    assert names() == "CBA"


def test_a_move_is_refused_as_a_patch_is(client, add, make_client):
    [a] = add("A")
    assert move(client, a, "nonsense").status_code == 422
    assert client.post("/api/orgs/%d/move" % a["id"], json={"updated_at": a["updated_at"]}).status_code == 422
    assert client.post("/api/orgs/999/move", json={"updated_at": "x", "status": "lead"}).status_code == 404
    body = {"updated_at": a["updated_at"], "status": "contacted"}
    stranger = make_client()
    assert stranger.post("/api/orgs/%d/move" % a["id"], json=body).status_code == 401
    del client.headers["x-binder"]
    assert client.post("/api/orgs/%d/move" % a["id"], json=body).status_code == 403


def test_the_place_is_not_part_of_the_record(client, add):
    [a] = add("A")
    assert "board_position" not in a
    assert client.patch("/api/orgs/%d" % a["id"], json={"updated_at": a["updated_at"], "board_position": 3}).status_code == 422
