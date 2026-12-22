"""Every tool against an in-process Binder, through an in-process MCP client."""

import json

import pytest
from mcp import Client

from conftest import meta, token

pytestmark = pytest.mark.anyio

READS = {"find", "org", "pipeline", "people", "ref"}
WRITES = {"log", "next_step", "edit_step", "move", "add_org", "edit_org", "add_contact", "edit_contact"}


@pytest.fixture
def acme(direct):
    org = direct.post("/api/orgs", json={"name": "Acme Studio", "value_estimate": 12000, "location": "Porto",
                                         "next_step": "Send the deck", "next_step_due": "2026-12-01"}).json()
    bo = direct.post("/api/orgs/%d/contacts" % org["id"], json={
        "name": "Bo Example", "role": "Founder", "email": "bo@example.com", "is_primary": True,
        "connector": True}).json()
    for n in range(7):
        direct.post("/api/orgs/%d/interactions" % org["id"], json={
            "type": "call", "summary": "Call number %d" % n, "happened_at": "2026-11-%02dT10:00:00Z" % (n + 1),
            "contact_ids": [bo["id"]]})
    org = direct.get("/api/orgs/%d" % org["id"]).json()
    return {"org": org, "bo": bo}


async def call(server, name, args, sub="ana@example.com", **kw):
    async with Client(server) as c:
        return await c.call_tool(name, args, meta=meta(sub, **kw) if sub else None)


def text(result):
    return "\n".join(c.text for c in result.content)


async def test_the_tools_and_their_annotations(server):
    async with Client(server) as c:
        tools = {t.name: t for t in (await c.list_tools()).tools}
    assert set(tools) == READS | WRITES
    for name in READS:
        assert tools[name].annotations.read_only_hint is True
    for name in WRITES:
        a = tools[name].annotations
        assert a.read_only_hint is False and a.destructive_hint is False
    for t in tools.values():
        assert t.description and t.input_schema["type"] == "object"
    assert "updated_at" in tools["move"].input_schema["required"]
    assert "updated_at" in tools["next_step"].input_schema["required"]
    assert "updated_at" in tools["edit_step"].input_schema["required"]


async def test_the_token_is_passed_through_with_x_binder(server, seen, acme):
    tok = token("rui@example.com")
    async with Client(server) as c:
        r = await c.call_tool("org", {"slug": "acme-studio"}, meta={"offdesk/token": tok})
    assert not r.is_error
    assert seen and all(req.headers["authorization"] == "Bearer " + tok for req in seen)
    assert all(req.headers["x-binder"] == "1" for req in seen)


async def test_no_token_is_refused_before_binder_is_called(server, seen, acme):
    r = await call(server, "find", {"query": "acme"}, sub=None)
    assert r.is_error and "token" in text(r)
    assert seen == []


async def test_a_token_binder_refuses_comes_back_as_an_error(server, acme):
    r = await call(server, "find", {"query": "acme"}, key=b"x" * 32)
    assert r.is_error and "Binder refused" in text(r) and "signature" in text(r)


async def test_find(server, acme):
    r = await call(server, "find", {"query": "Bo"})
    out = text(r)
    assert not r.is_error
    assert "Acme Studio (acme-studio)" in out and "lead" in out
    assert "Bo Example" in out
    nothing = await call(server, "find", {"query": "zzzz"})
    assert "Nothing" in text(nothing)


async def test_org_shows_the_record_contacts_and_last_five(server, acme):
    out = text(await call(server, "org", {"slug": "acme-studio"}))
    assert "Acme Studio (acme-studio)" in out
    assert "Stage: lead" in out
    assert "Next step (step " in out and "Send the deck, due 2026-12-01 (message)" in out
    assert acme["org"]["updated_at"] in out
    assert "#%d Bo Example" % acme["bo"]["id"] in out and "key person" in out and "bo@example.com" in out
    assert "Call number 6" in out and "Call number 2" in out and "Call number 1" not in out
    assert "5 of 7" in out
    assert '"id"' not in out   # plain text, not Binder's JSON


async def test_org_unknown(server):
    r = await call(server, "org", {"slug": "nope"})
    assert r.is_error and "nope" in text(r)


async def test_ref_resolves_an_organisation_for_the_core(server, acme, monkeypatch):
    monkeypatch.setenv("BINDER_WEB_URL", "https://binder.example.com/")
    r = await call(server, "ref", {"kind": "org", "id": "acme-studio"})
    assert not r.is_error, text(r)
    got = json.loads(text(r))
    assert got == {"title": "Acme Studio", "url": "https://binder.example.com/o/acme-studio",
                   "summary": "Lead, stage lead; next: Send the deck, due 2026-12-01"}


async def test_ref_of_an_unknown_record_is_missing_not_an_error(server, acme):
    r = await call(server, "ref", {"kind": "org", "id": "nope"})
    assert not r.is_error and json.loads(text(r)) == {"missing": True}


async def test_ref_without_a_web_address_gives_no_link(server, acme, monkeypatch):
    monkeypatch.delenv("BINDER_WEB_URL", raising=False)
    got = json.loads(text(await call(server, "ref", {"kind": "org", "id": "acme-studio"})))
    assert got["title"] == "Acme Studio" and got["url"] == ""


async def test_ref_knows_only_organisations(server, acme):
    r = await call(server, "ref", {"kind": "person", "id": "bo"})
    assert r.is_error and "kind" in text(r)


async def test_pipeline(server, direct, acme):
    other = direct.post("/api/orgs", json={"name": "Beta Lda"}).json()
    direct.patch("/api/orgs/%d" % other["id"], json={"updated_at": other["updated_at"], "status": "proposal_sent"})
    out = text(await call(server, "pipeline", {}))
    assert out.index("lead (1)") < out.index("proposal_sent (1)")
    assert "Acme Studio (acme-studio)" in out and "Beta Lda (beta-lda)" in out
    clients = text(await call(server, "pipeline", {"kind": "client"}))
    assert "No client" in clients


async def test_people(server, acme):
    out = text(await call(server, "people", {}))
    assert "Bo Example" in out and "Founder" in out and "Acme Studio (acme-studio)" in out
    assert "No key people match" in text(await call(server, "people", {"query": "zzzz"}))


async def test_log_records_who_through_the_token(server, direct, acme):
    r = await call(server, "log", {"slug": "acme-studio", "type": "meeting", "summary": "Met at their office",
                                   "contact_ids": [acme["bo"]["id"]], "next_step": "Price it",
                                   "next_step_due": "2026-12-05"}, sub="rui@example.com")
    assert not r.is_error, text(r)
    assert "Logged a meeting on Acme Studio" in text(r)
    [latest] = [i for i in direct.get("/api/orgs/%d/interactions" % acme["org"]["id"]).json()
                if i["summary"] == "Met at their office"]
    assert latest["author_email"] == "rui@example.com" and latest["contact_ids"] == [acme["bo"]["id"]]


async def test_an_agent_is_recorded_as_the_agent(server, direct, acme):
    r = await call(server, "log", {"slug": "acme-studio", "type": "note", "summary": "Seen in the news"},
                   sub="agent:digest", agent="digest")
    assert not r.is_error, text(r)
    notes = [i for i in direct.get("/api/orgs/%d/interactions" % acme["org"]["id"]).json() if i["type"] == "note"]
    assert notes[0]["author_email"] == "agent:digest"


async def test_log_refuses_a_bad_type(server, acme):
    r = await call(server, "log", {"slug": "acme-studio", "type": "fax", "summary": "x"})
    assert r.is_error and "type" in text(r)


async def test_next_step(server, direct, acme):
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": "Call Bo",
                                         "due": "2026-12-10", "updated_at": acme["org"]["updated_at"]})
    assert not r.is_error, text(r)
    now = direct.get("/api/orgs/%d" % acme["org"]["id"]).json()
    assert (now["next_step"], now["next_step_due"], now["updated_by"]) == ("Call Bo", "2026-12-10", "ana@example.com")
    assert now["updated_at"] in text(r)


async def test_a_stale_write_says_read_it_again(server, acme):
    r = await call(server, "move", {"slug": "acme-studio", "status": "contacted", "updated_at": "2020-01-01"})
    assert r.is_error
    assert "changed since you read it; read it again" in text(r)


async def test_move_and_won(server, direct, acme):
    r = await call(server, "move", {"slug": "acme-studio", "status": "contacted",
                                    "updated_at": acme["org"]["updated_at"]})
    assert not r.is_error and "from lead to contacted" in text(r)
    now = direct.get("/api/orgs/%d" % acme["org"]["id"]).json()
    r = await call(server, "move", {"slug": "acme-studio", "status": "won", "updated_at": now["updated_at"]})
    assert "won" in text(r) and "active client" in text(r)
    bad = await call(server, "move", {"slug": "acme-studio", "status": "maybe",
                                      "updated_at": direct.get("/api/orgs/%d" % acme["org"]["id"]).json()["updated_at"]})
    assert bad.is_error and "maybe" in text(bad)


async def test_add_org_as_the_person_with_its_introducer(server, direct, acme):
    ref = direct.post("/api/orgs", json={"name": "Pat Example", "kind": "referrer"}).json()
    r = await call(server, "add_org", {"name": "Example Windows", "sector": "construction_installations", "location": "Leiria",
                                       "source": "Introduced by Pat", "introduced_by": ref["slug"],
                                       "next_step": "Call them", "next_step_due": "2026-12-04",
                                       "tags": ["windows"], "value_estimate": 5000})
    assert not r.is_error, text(r)
    assert text(r).startswith("Added Example Windows (example-windows) to Binder: lead, lead.")
    o = direct.get("/api/orgs/by-slug/example-windows").json()
    assert (o["sector"], o["location"], o["next_step"], o["tags"], o["value_estimate"]) == (
        "construction_installations", "Leiria", "Call them", ["windows"], 5000)
    assert o["introduced_by"]["slug"] == ref["slug"] and o["updated_by"] == "ana@example.com"


async def test_add_org_refuses_a_name_binder_has(server, direct, acme):
    r = await call(server, "add_org", {"name": "acme  studio"})
    assert r.is_error and "already has Acme Studio (acme-studio)" in text(r)
    assert len(direct.get("/api/orgs").json()) == 1


async def test_edit_org(server, direct, acme):
    r = await call(server, "edit_org", {"slug": "acme-studio", "updated_at": acme["org"]["updated_at"],
                                        "website": "https://acme.example.com", "location": None})
    assert not r.is_error, text(r)
    o = direct.get("/api/orgs/%d" % acme["org"]["id"]).json()
    assert o["website"] == "https://acme.example.com" and o["location"] is None
    assert "Changed website, location on Acme Studio" in text(r)
    r = await call(server, "edit_org", {"slug": "acme-studio", "updated_at": o["updated_at"]})
    assert r.is_error and "Nothing to change" in text(r)
    r = await call(server, "edit_org", {"slug": "acme-studio", "updated_at": "2020-01-01", "location": "x"})
    assert r.is_error and "read it again" in text(r)


async def test_org_tools_do_not_offer_description(server):
    async with Client(server) as c:
        tools = {t.name: t for t in (await c.list_tools()).tools}
    for name in ("add_org", "edit_org"):
        props = tools[name].input_schema["properties"]
        assert "description" not in props and "works_at" in props
    assert "works_at" in tools["edit_org"].description and "cannot change" in tools["edit_org"].description


async def test_a_referrer_has_works_at_and_no_value(server, direct):
    r = await call(server, "add_org", {"name": "Pat Example", "kind": "referrer", "works_at": "Example Windows",
                                       "summary": "Opens doors in Leiria"})
    assert not r.is_error, text(r)
    o = direct.get("/api/orgs/by-slug/pat-example").json()
    assert o["works_at"] == "Example Windows"
    shown = text(await call(server, "org", {"slug": "pat-example"}))
    assert "Works at: Example Windows" in shown and "Summary: Opens doors in Leiria" in shown and "About:" not in shown
    r = await call(server, "edit_org", {"slug": "pat-example", "updated_at": o["updated_at"],
                                        "value_estimate": 100})
    assert r.is_error
    r = await call(server, "edit_org", {"slug": "pat-example", "updated_at": o["updated_at"], "works_at": "Acme"})
    assert not r.is_error, text(r)


async def test_add_and_edit_a_contact(server, direct, acme):
    r = await call(server, "add_contact", {"slug": "acme-studio", "name": "Cy Example", "role": "Buyer",
                                           "email": "cy@example.com", "is_primary": False})
    assert not r.is_error, text(r)
    cy = [c for c in direct.get("/api/orgs/%d/contacts" % acme["org"]["id"]).json() if c["name"] == "Cy Example"][0]
    assert text(r) == "Added #%d Cy Example to Acme Studio (acme-studio)." % cy["id"]
    r = await call(server, "edit_contact", {"id": cy["id"], "role": "Head of buying", "connector": True,
                                            "preferred_channel": "whatsapp", "preferred_language": "pt"})
    assert not r.is_error, text(r)
    cy = direct.get("/api/contacts/%d" % cy["id"]).json()
    assert cy["role"] == "Head of buying" and cy["connector"] in (True, 1) and cy["preferred_channel"] == "whatsapp"
    assert cy["preferred_language"] == "pt"
    assert "prefers whatsapp" in text(await call(server, "org", {"slug": "acme-studio"}))
    assert "writes in pt" in text(await call(server, "org", {"slug": "acme-studio"}))
    r = await call(server, "edit_contact", {"id": cy["id"], "preferred_channel": None})
    assert not r.is_error, text(r)
    assert direct.get("/api/contacts/%d" % cy["id"]).json()["preferred_channel"] is None
    r = await call(server, "edit_contact", {"id": cy["id"]})
    assert r.is_error and "Nothing to change" in text(r)


async def test_unknown_tool_and_bad_arguments(server, acme):
    r = await call(server, "delete", {"slug": "acme-studio"})
    assert r.is_error
    r = await call(server, "org", {})
    assert r.is_error and "slug" in text(r)


async def test_binder_down_is_a_plain_error(acme):
    import httpx
    from binder_mcp.server import make_server

    def refuse(request):
        raise httpx.ConnectError("refused")

    srv = make_server(httpx.AsyncClient(transport=httpx.MockTransport(refuse), base_url="http://binder"))
    r = await call(srv, "find", {"query": "acme"})
    assert r.is_error and "Binder did not answer" in text(r)
    assert "Bearer" not in text(r)


def mock_server(handler):
    import httpx
    from binder_mcp.server import make_server
    return make_server(httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://binder"))


@pytest.mark.parametrize("status, body, ctype", [
    (500, b"[1, 2]", "application/json"),                                   # an error body that is not an object
    (422, b'{"detail": [{"loc": ["q"], "msg": "bad"}]}', "application/json"),  # a detail that is a list
    (502, b"<html>Bad gateway</html>", "text/html"),                         # not JSON at all
    (200, b"<html>not json</html>", "text/html"),                            # a 2xx that is not JSON
    (200, b'{"unexpected": true}', "application/json"),                      # JSON of the wrong shape
])
async def test_an_unexpected_reply_is_a_short_plain_error(status, body, ctype):
    import httpx
    srv = mock_server(lambda req: httpx.Response(status, content=body, headers={"content-type": ctype}))
    r = await call(srv, "find", {"query": "acme"})
    out = text(r)
    assert r.is_error
    assert len(out) < 200 and "Traceback" not in out and "Error(" not in out and "<html>" not in out


@pytest.mark.parametrize("name, args, word", [
    ("find", {"query": 5}, "query"),
    ("find", {"query": "x", "kind": "planet"}, "kind"),
    ("org", {"slug": ["a"]}, "slug"),
    ("log", {"slug": "acme-studio", "type": "call", "summary": "x", "contact_ids": ["one"]}, "contact_ids"),
    ("log", {"slug": "acme-studio", "type": "call", "summary": "x", "contact_ids": 3}, "contact_ids"),
    ("next_step", {"slug": "acme-studio", "next_step": 7, "updated_at": "x"}, "next_step"),
    ("next_step", {"slug": "acme-studio", "next_step": "x", "due": "tomorrow", "updated_at": "x"}, "due"),
    ("move", {"slug": "acme-studio", "status": None, "updated_at": "x"}, "status"),
])
async def test_arguments_of_the_wrong_type_are_refused_before_binder(server, seen, name, args, word):
    r = await call(server, name, args)
    assert r.is_error and word in text(r)
    assert seen == []


async def test_org_lists_at_most_fifty_contacts_and_says_how_many_more(server, direct, acme):
    for n in range(55):
        direct.post("/api/orgs/%d/contacts" % acme["org"]["id"], json={"name": "Person %02d" % n})
    out = text(await call(server, "org", {"slug": "acme-studio"}))
    shown = out.split("Contacts:\n")[1].split("Last interactions")[0]
    assert shown.count("- #") == 50
    assert "and 6 more contacts" in out


async def test_org_lists_the_steps_planned_after_the_next(server, direct, acme):
    oid = acme["org"]["id"]
    direct.post("/api/orgs/%d/steps" % oid, json={"text": "Book the workshop", "due": "2026-12-20"})
    direct.post("/api/orgs/%d/steps" % oid, json={"text": "Ask for a referral"})
    out = text(await call(server, "org", {"slug": "acme-studio"}))
    ids = {st["text"]: _sid(st) for st in direct.get("/api/orgs/%d" % oid).json()["steps"]}
    assert "Next step (%s): Send the deck, due 2026-12-01 (message)" % ids["Send the deck"] in out
    assert "Planned after it:\n- %s: Book the workshop, due 2026-12-20 (message)" % ids["Book the workshop"] in out
    assert "- %s: Ask for a referral (message)" % ids["Ask for a referral"] in out


async def test_clearing_the_next_step_brings_up_the_planned_one_after_it(server, direct, acme):
    oid = acme["org"]["id"]
    direct.post("/api/orgs/%d/steps" % oid, json={"text": "Book the workshop", "due": "2026-12-20"})
    o = direct.get("/api/orgs/%d" % oid).json()
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": None, "due": None,
                                         "updated_at": o["updated_at"]})
    assert not r.is_error, text(r)
    assert "next: Book the workshop, due 2026-12-20" in text(r)


def _sid(st):
    return "step %d, updated_at %s" % (st["id"], st["updated_at"])


def _first_step(direct, oid):
    return direct.get("/api/orgs/%d" % oid).json()["steps"][0]


async def test_next_step_takes_a_time_and_a_type(server, direct, acme):
    oid = acme["org"]["id"]
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": "Call Bo", "due": "2026-12-10",
                                         "time": "16:00", "type": "call", "updated_at": acme["org"]["updated_at"]})
    assert not r.is_error, text(r)
    st = _first_step(direct, oid)
    assert (st["text"], st["due"], st["start_time"], st["type"]) == ("Call Bo", "2026-12-10", "16:00", "call")
    assert "Call Bo, due 2026-12-10 16:00 (call)" in text(r)
    # omitted, both stay as they are when the words change
    o = direct.get("/api/orgs/%d" % oid).json()
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": "Call Bo again", "due": "2026-12-10",
                                         "updated_at": o["updated_at"]})
    assert not r.is_error, text(r)
    st = _first_step(direct, oid)
    assert (st["text"], st["start_time"], st["type"]) == ("Call Bo again", "16:00", "call")
    # time alone moves the call; null clears it
    o = direct.get("/api/orgs/%d" % oid).json()
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": "Call Bo again", "time": "17:30",
                                         "updated_at": o["updated_at"]})
    assert not r.is_error, text(r)
    assert _first_step(direct, oid)["start_time"] == "17:30"
    o = direct.get("/api/orgs/%d" % oid).json()
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": "Call Bo again", "time": None,
                                         "updated_at": o["updated_at"]})
    assert not r.is_error, text(r)
    assert _first_step(direct, oid)["start_time"] is None


async def test_next_step_refuses_a_bad_time_or_type_before_binder(server, seen, acme):
    for extra, word in (({"time": "4pm"}, "time"), ({"type": "note"}, "type"), ({"type": "fax"}, "type")):
        r = await call(server, "next_step", dict({"slug": "acme-studio", "next_step": "x",
                                                  "updated_at": acme["org"]["updated_at"]}, **extra))
        assert r.is_error and word in text(r)
    assert seen == []


async def test_next_step_time_without_a_due_date_is_refused(server, direct):
    o = direct.post("/api/orgs", json={"name": "Dateless Lda"}).json()
    r = await call(server, "next_step", {"slug": "dateless-lda", "next_step": "Call", "time": "10:00",
                                         "updated_at": o["updated_at"]})
    assert r.is_error and "due date" in text(r)


async def test_add_org_takes_a_time_and_a_type_for_its_next_step(server, direct):
    r = await call(server, "add_org", {"name": "Timed Lda", "next_step": "Call them", "next_step_due": "2026-12-04",
                                       "next_step_time": "09:30", "next_step_type": "call"})
    assert not r.is_error, text(r)
    o = direct.get("/api/orgs/by-slug/timed-lda").json()
    [st] = o["steps"]
    assert (st["text"], st["due"], st["start_time"], st["type"]) == ("Call them", "2026-12-04", "09:30", "call")
    r = await call(server, "add_org", {"name": "Plain Lda", "next_step": "Call them", "next_step_due": "2026-12-04"})
    assert not r.is_error, text(r)
    [st] = direct.get("/api/orgs/by-slug/plain-lda").json()["steps"]
    assert (st["start_time"], st["type"]) == (None, "message")


async def test_the_description_field_is_gone_from_every_tool(server):
    async with Client(server) as c:
        tools = (await c.list_tools()).tools
    assert not [t.name for t in tools if "description" in t.input_schema["properties"]]
    r = await call(server, "add_org", {"name": "Described Lda", "description": "x"})
    assert r.is_error and "Unknown argument description" in text(r)


async def test_log_plans_its_next_step_after_the_ones_already_planned(server, direct, acme):
    oid = acme["org"]["id"]
    r = await call(server, "log", {"slug": "acme-studio", "type": "call", "summary": "Spoke", "next_step": "Price it",
                                   "next_step_due": "2026-12-15", "next_step_time": "10:30",
                                   "next_step_type": "call", "contact_ids": [acme["bo"]["id"]]})
    assert not r.is_error, text(r)
    steps = direct.get("/api/orgs/%d" % oid).json()["steps"]
    assert [st["text"] for st in steps] == ["Send the deck", "Price it"]
    st = steps[1]
    assert (st["due"], st["start_time"], st["type"], st["contact_ids"]) == ("2026-12-15", "10:30", "call",
                                                                            [acme["bo"]["id"]])
    assert "Planned %s: Price it, due 2026-12-15 10:30 (call)" % _sid(st) in text(r)
    i = direct.get("/api/orgs/%d/interactions" % oid).json()[0]
    assert (i["summary"], i["next_step"], i["next_step_due"]) == ("Spoke", "Price it", "2026-12-15")


async def test_log_without_a_next_step_plans_nothing(server, direct, acme):
    r = await call(server, "log", {"slug": "acme-studio", "type": "note", "summary": "Read their site"})
    assert not r.is_error, text(r)
    assert "Planned" not in text(r)
    assert [st["text"] for st in direct.get("/api/orgs/%d" % acme["org"]["id"]).json()["steps"]] == ["Send the deck"]


async def test_log_with_an_undated_next_step_makes_it_the_next_when_none_is_planned(server, direct):
    o = direct.post("/api/orgs", json={"name": "Empty Lda"}).json()
    r = await call(server, "log", {"slug": "empty-lda", "type": "email", "summary": "Wrote", "next_step": "Wait"})
    assert not r.is_error, text(r)
    o = direct.get("/api/orgs/%d" % o["id"]).json()
    assert o["next_step"] == "Wait" and o["steps"][0]["type"] == "message"


async def test_log_refuses_a_time_or_type_it_cannot_place_before_writing(server, seen, direct, acme):
    oid = acme["org"]["id"]
    before = len(direct.get("/api/orgs/%d/interactions" % oid).json())
    seen.clear()
    for extra, word in (({"next_step_type": "call"}, "next_step"), ({"next_step_time": "10:00"}, "next_step"),
                        ({"next_step": "Call", "next_step_time": "10:00"}, "next_step_due")):
        r = await call(server, "log", dict({"slug": "acme-studio", "type": "call", "summary": "Spoke"}, **extra))
        assert r.is_error and word in text(r)
    assert seen == []
    assert len(direct.get("/api/orgs/%d/interactions" % oid).json()) == before


async def test_org_and_pipeline_show_time_and_type_and_org_the_full_text(server, direct, acme):
    oid = acme["org"]["id"]
    long = "Send the full revised proposal with the updated pricing and the new timeline " * 4
    direct.post("/api/orgs/%d/steps" % oid, json={"text": long, "due": "2026-12-20", "type": "email",
                                                  "start_time": "11:15"})
    first = _first_step(direct, oid)
    o = direct.get("/api/orgs/%d" % oid).json()
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": long.strip(), "due": "2026-11-30",
                                         "time": "08:05", "type": "meeting", "updated_at": o["updated_at"]})
    assert not r.is_error, text(r)
    out = text(await call(server, "org", {"slug": "acme-studio"}))
    steps = direct.get("/api/orgs/%d" % oid).json()["steps"]
    assert "Next step (%s): %s, due 2026-11-30 08:05 (meeting)" % (_sid(steps[0]), long.strip()) in out
    assert "…" not in out
    assert "- %s: %s, due 2026-12-20 11:15 (email)" % (_sid(steps[1]), long.strip()) in out
    assert first["id"] in (steps[0]["id"], steps[1]["id"])
    pipe = text(await call(server, "pipeline", {}))
    assert "due 2026-11-30 08:05 (meeting)" in pipe


async def test_edit_step_changes_a_later_step_by_its_id(server, direct, acme):
    oid = acme["org"]["id"]
    later = direct.post("/api/orgs/%d/steps" % oid, json={"text": "Book the workshop", "due": "2026-12-20"}).json()
    before = direct.get("/api/orgs/%d" % oid).json()
    r = await call(server, "edit_step", {"id": later["id"], "text": "Book the big workshop", "time": "14:00",
                                         "type": "meeting", "due": "2026-12-21", "updated_at": later["updated_at"]})
    assert not r.is_error, text(r)
    st = direct.get("/api/steps/%d" % later["id"]).json()
    assert "Changed text, time, type, due on %s: Book the big workshop, due 2026-12-21 14:00 (meeting)" % _sid(st) \
        in text(r)
    assert (st["text"], st["due"], st["start_time"], st["type"]) == ("Book the big workshop", "2026-12-21", "14:00",
                                                                     "meeting")
    now = direct.get("/api/orgs/%d" % oid).json()
    assert now["next_step"] == "Send the deck" and now["updated_at"] == before["updated_at"]
    r = await call(server, "edit_step", {"id": later["id"], "time": None, "updated_at": st["updated_at"]})
    assert not r.is_error, text(r)
    assert direct.get("/api/steps/%d" % later["id"]).json()["start_time"] is None


async def test_edit_step_errors(server, direct, acme):
    st = _first_step(direct, acme["org"]["id"])
    at = st["updated_at"]
    r = await call(server, "edit_step", {"id": st["id"], "updated_at": at})
    assert r.is_error and "Nothing to change" in text(r)
    r = await call(server, "edit_step", {"id": 99999, "text": "x", "updated_at": at})
    assert r.is_error and "99999" in text(r)
    r = await call(server, "edit_step", {"id": st["id"], "time": "25:00", "updated_at": at})
    assert r.is_error and "time" in text(r)
    r = await call(server, "edit_step", {"id": st["id"], "due": None, "time": "10:00", "updated_at": at})
    assert r.is_error
    r = await call(server, "edit_step", {"id": st["id"], "text": "x"})
    assert r.is_error and "updated_at" in text(r)


async def test_edit_step_refuses_a_step_changed_since_it_was_read(server, direct, acme):
    st = _first_step(direct, acme["org"]["id"])
    # someone changes it in the browser after the agent read it
    direct.patch("/api/steps/%d" % st["id"], json={"updated_at": st["updated_at"], "text": "Send the new deck"})
    r = await call(server, "edit_step", {"id": st["id"], "text": "Send the old deck", "updated_at": st["updated_at"]})
    assert r.is_error and "changed since you read it" in text(r)
    assert direct.get("/api/steps/%d" % st["id"]).json()["text"] == "Send the new deck"


async def test_org_shows_a_next_step_with_a_due_date_and_no_words(server, direct):
    o = direct.post("/api/orgs", json={"name": "Wordless Lda", "next_step_due": "2026-12-09"}).json()
    [st] = direct.get("/api/orgs/%d" % o["id"]).json()["steps"]
    out = text(await call(server, "org", {"slug": "wordless-lda"}))
    assert "Next step (%s): (no words), due 2026-12-09 (message)" % _sid(st) in out


async def test_log_takes_a_channel_and_says_it_in_words(server, direct, acme):
    r = await call(server, "log", {"slug": "acme-studio", "type": "meeting", "channel": "in_person", "summary": "Met",
                                   "next_step": "Ping", "next_step_type": "message",
                                   "next_step_channel": "whatsapp"})
    assert not r.is_error, text(r)
    assert "Logged an in-person meeting on" in text(r) and "(WhatsApp message)" in text(r)
    out = text(await call(server, "org", {"slug": "acme-studio"}))
    assert "in-person meeting by ana@example.com" in out
    assert "(WhatsApp message)" in out
    r = await call(server, "log", {"slug": "acme-studio", "type": "message", "channel": "whatsapp", "summary": "Sent"})
    assert "Logged a WhatsApp message on" in text(r)


async def test_log_refuses_a_next_step_channel_without_a_next_step(server, seen, acme):
    r = await call(server, "log", {"slug": "acme-studio", "type": "call", "summary": "x", "next_step_channel": "video"})
    assert r.is_error and "need a next_step" in text(r)
    assert not [q for q in seen if q.method == "POST"]


async def test_a_channel_that_does_not_fit_comes_back_from_binder(server, acme):
    r = await call(server, "log", {"slug": "acme-studio", "type": "email", "channel": "phone", "summary": "x"})
    assert r.is_error and "An email has no channel" in text(r)


async def test_next_step_and_edit_step_set_and_clear_the_channel(server, direct, acme):
    org = acme["org"]
    r = await call(server, "next_step", {"slug": "acme-studio", "next_step": "Ring", "type": "call",
                                         "channel": "phone", "updated_at": org["updated_at"]})
    assert not r.is_error, text(r)
    assert "(phone call)" in text(r)
    assert "(phone call)" in text(await call(server, "pipeline", {}))
    step = direct.get("/api/orgs/%d" % org["id"]).json()["steps"][0]
    r = await call(server, "edit_step", {"id": step["id"], "channel": "video", "updated_at": step["updated_at"]})
    assert not r.is_error and "(video call)" in text(r)
    step = direct.get("/api/steps/%d" % step["id"]).json()
    r = await call(server, "edit_step", {"id": step["id"], "channel": None, "updated_at": step["updated_at"]})
    assert not r.is_error and "(call)" in text(r)
    r = await call(server, "edit_step", {"id": step["id"], "channel": "fax", "updated_at": step["updated_at"]})
    assert r.is_error and "phone, video, in_person" in text(r)


async def test_add_org_takes_a_next_step_channel(server, direct):
    r = await call(server, "add_org", {"name": "New Co", "next_step": "Ring", "next_step_type": "call",
                                       "next_step_channel": "video"})
    assert not r.is_error, text(r)
    assert direct.get("/api/orgs/by-slug/new-co").json()["steps"][0]["channel"] == "video"
