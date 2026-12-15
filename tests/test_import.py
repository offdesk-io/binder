import csv
import json

import pytest

from binder.db import connect, migrate
from binder.repo import interactions, orgs
from scripts import import_from_bench as imp
from tests.conftest import FIXTURE_BOARD, TEAM_EMAILS


def tasks(bench_core):
    from binder.bench import bucket_tasks, load_todo
    return bucket_tasks(load_todo(bench_core), FIXTURE_BOARD.read_text(), "Leads")


def test_plan_proposes_one_org_per_task(bench_core):
    rows = imp.plan_rows(tasks(bench_core))
    by_key = {r["task_key"]: r for r in rows}
    assert by_key["aa0002"] == {"task_key": "aa0002", "title": "Acme Studio follow-up",
                                "name": "Acme Studio follow-up", "slug": "acme-studio", "status": "in_conversation",
                                "owner": "ana@example.com", "note": "Wants a quote for the archive tool.\n- [ ] Send the quote"}
    assert by_key["aa0001"]["status"] == "parked"  # ticked
    assert by_key["aa0004"]["status"] == "lead" and by_key["aa0004"]["owner"] == ""  # [to:: Ben] is not an email
    assert by_key["aa0004"]["slug"] == "northwind-trading"  # no lead tag: slug from the title


def test_plan_file_round_trips(tmp_path, bench_core):
    path = tmp_path / "import-plan.csv"
    imp.write_plan(str(path), imp.plan_rows(tasks(bench_core)))
    assert imp.read_plan(str(path)) == imp.plan_rows(tasks(bench_core))


def apply(tmp_path, rows):
    conn = connect(str(tmp_path / "t.db"))
    migrate(conn)
    links = imp.apply_rows(conn, rows, by="ana@example.com", team=TEAM_EMAILS)
    return conn, links


def test_apply_creates_orgs_merges_same_slug_and_skips_blank(tmp_path, bench_core):
    rows = imp.plan_rows(tasks(bench_core))
    for r in rows:
        if r["task_key"] == "acme-site":
            r["slug"] = "acme-studio"  # the owner merges the second Acme task into the first
        if r["task_key"] == "aa0001":
            r["slug"] = ""  # and skips the old one
    conn, links = apply(tmp_path, rows)
    assert links == {"aa0002": "acme-studio", "aa0004": "northwind-trading", "acme-site": "acme-studio",
                     "aa0005": "birch-co"}
    acme = orgs.get_by_slug(conn, "acme-studio")
    assert (acme["name"], acme["status"], acme["owner_email"]) == ("Acme Studio follow-up", "in_conversation",
                                                                  "ana@example.com")
    notes = interactions.list_for_org(conn, acme["id"])
    assert len(notes) == 2 and all(n["type"] == "note" for n in notes)
    assert any("From the Bench task \"Acme Studio follow-up\" (aa0002)" in n["summary"] for n in notes)
    assert orgs.get_by_slug(conn, "northwind-trading")["owner_email"] == "ana@example.com"  # the importer


def test_apply_twice_adds_nothing_twice(tmp_path, bench_core):
    rows = imp.plan_rows(tasks(bench_core))
    conn, _ = apply(tmp_path, rows)
    imp.apply_rows(conn, rows, by="ana@example.com", team=TEAM_EMAILS)
    acme = orgs.get_by_slug(conn, "acme-studio")
    assert len(interactions.list_for_org(conn, acme["id"])) == 2
    assert conn.execute("SELECT count(*) FROM organisations").fetchone()[0] == 4


def test_apply_refuses_an_unknown_status(tmp_path, bench_core):
    rows = imp.plan_rows(tasks(bench_core))
    rows[0]["status"] = "maybe"
    with pytest.raises(imp.PlanError, match="maybe"):
        apply(tmp_path, rows)


def test_links_file(tmp_path):
    path = tmp_path / "import-links.json"
    imp.write_links(str(path), "work", {"aa0002": "acme-studio"})
    assert json.loads(path.read_text()) == {"board": "work", "links": {"aa0002": "acme-studio"}}


def test_a_non_email_owner_is_refused_before_anything_is_written(tmp_path, bench_core):
    rows = imp.plan_rows(tasks(bench_core))
    rows[0]["owner"] = "Ben"
    conn = connect(str(tmp_path / "t.db"))
    migrate(conn)
    with pytest.raises(imp.PlanError, match="Ben"):
        imp.apply_rows(conn, rows, by="ana@example.com", team=TEAM_EMAILS)
    assert conn.execute("SELECT count(*) FROM organisations").fetchone()[0] == 0


def test_a_blank_owner_is_none_and_the_by_flag_must_be_an_email():
    assert imp._owner_of("", "aa0002") is None
    assert imp._owner_of("  ", "aa0002") is None
    assert imp._owner_of("Ana@Example.com ", "aa0002") == "ana@example.com"
    with pytest.raises(imp.PlanError, match="--by"):
        imp._email("nope", "--by")


def test_a_note_from_the_same_task_is_not_added_again_under_a_new_title(tmp_path, bench_core):
    rows = imp.plan_rows(tasks(bench_core))
    conn, _ = apply(tmp_path, rows)
    acme = orgs.get_by_slug(conn, "acme-studio")
    for n in interactions.list_for_org(conn, acme["id"]):
        interactions.update(conn, n["id"], {"summary": n["summary"].replace('"Acme Studio follow-up"', '"Renamed"'),
                                            "updated_at": n["updated_at"]}, "ana@example.com")
    imp.apply_rows(conn, [dict(r, title="Renamed") for r in rows], by="ana@example.com", team=TEAM_EMAILS)
    assert len(interactions.list_for_org(conn, acme["id"])) == 2


def test_plan_says_when_it_cannot_read_the_board(tmp_path, bench_core, monkeypatch, capsys):
    from scripts import import_from_bench as imp
    monkeypatch.setenv("BINDER_DB", str(tmp_path / "b.db"))
    monkeypatch.setenv("BINDER_BENCH_FILE", str(tmp_path / "missing.md"))
    monkeypatch.setenv("BINDER_BENCH_CORE", bench_core)
    assert imp.main(["plan", "--out", str(tmp_path / "plan.csv")]) == 2
    assert "Could not read" in capsys.readouterr().out


def _row(key, slug, owner=""):
    return {"task_key": key, "title": slug.title(), "name": slug.title(), "slug": slug, "status": "lead",
            "owner": owner, "note": ""}


def test_an_owner_off_the_team_on_a_later_row_refuses_the_whole_plan(tmp_path):
    conn = connect(str(tmp_path / "t.db"))
    migrate(conn)
    rows = [_row("k1", "first-co", "ana@example.com"), _row("k2", "second-co", "ghost@example.com")]
    with pytest.raises(imp.PlanError, match="k2.*ghost@example.com"):
        imp.apply_rows(conn, rows, by="ana@example.com", team=TEAM_EMAILS)
    assert conn.execute("SELECT count(*) FROM organisations").fetchone()[0] == 0
    # with an empty team any owner is refused, as orgs.create does
    with pytest.raises(imp.PlanError, match="none set"):
        imp.apply_rows(conn, [_row("k1", "first-co", "ana@example.com")], by="ana@example.com", team=[])
    assert conn.execute("SELECT count(*) FROM organisations").fetchone()[0] == 0
    # a blank owner and an existing organisation are not checked, since create would not
    imp.apply_rows(conn, [_row("k1", "first-co")], by="ana@example.com", team=TEAM_EMAILS)
    imp.apply_rows(conn, [_row("k1", "first-co", "ghost@example.com")], by="ana@example.com", team=TEAM_EMAILS)
