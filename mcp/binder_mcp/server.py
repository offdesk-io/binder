"""Binder's tools for the Offdesk core, over MCP on stdio.

Each call carries the core's signed token in its request meta (`offdesk/token`). The token goes to
Binder as `Authorization: Bearer`, so Binder itself decides who is asking and what they may do; a call
without one is refused here before Binder is reached. Every request carries `X-Binder: 1`, which Binder
asks of writes. Answers are short plain text for the model, never Binder's JSON in full; Binder's
errors come back as tool errors with its own message.

BINDER_URL is Binder's address (default http://127.0.0.1:8770, on the same machine as the core). BINDER_WEB_URL is
the address people open Binder at (https://binder.example.com), for the links `ref` gives; unset, it gives none.

`ref` is for the core rather than the model: it resolves a reference between modules (`binder:org/<slug>`, core
step 9b) and answers with a small JSON object, `{"title", "url", "summary"}`, or `{"missing": true}` when there is
no such record."""

import json

import os
import re
from typing import Any, Awaitable, Callable, Dict, List, Optional
from urllib.parse import quote

import anyio
import httpx
import mcp.types as types
from mcp.server.lowlevel import Server
from mcp.server.stdio import stdio_server

DEFAULT_URL = "http://127.0.0.1:8770"
LAST = 5            # interactions shown with an organisation
MAX_TEXT = 300      # characters of a summary shown in a list
MAX_ROWS = 50       # lines in a list

READ = types.ToolAnnotations(read_only_hint=True)
WRITE = types.ToolAnnotations(read_only_hint=False, destructive_hint=False)
KINDS = ["lead", "client", "partner", "referrer"]
TYPES = ["call", "email", "meeting", "message", "note"]
DATE = {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$"}
# A planned step is never a note (binder/statuses.py, STEP_TYPES); copied here, since this package does not import Binder.
STEP_TYPES = ["call", "email", "meeting", "message"]
# Binder's own lists (binder/statuses.py, TYPE_CHANNELS and CHANNEL_VERBS), copied for the same reason.
CHANNEL_WORDS = {"phone": "phone call", "video": "video call", "in_person": "in-person meeting",
                 "whatsapp": "WhatsApp message", "linkedin": "LinkedIn message", "sms": "text message",
                 "slack": "Slack message"}
FITS = ("phone or video for a call, in_person for a meeting, whatsapp, linkedin, sms or slack for a message; "
        "an email or a note has none. A video call is a call, and a meeting is in person.")


# For a planned step's channel.
WITH_TYPE = ("Give the type along with it when the step is new or its type is changing (for a video call, type call "
             "and channel video), since a new step without a type is a message.")


def _channel(description: str, clearable: bool = False, step: bool = False) -> Dict[str, Any]:
    fits = "%s %s" % (FITS, WITH_TYPE) if step else FITS
    if clearable:
        return {"type": ["string", "null"], "enum": list(CHANNEL_WORDS) + [None],
                "description": "%s: %s Left out, it stays unless a new type does not take it. Null clears it."
                               % (description, fits)}
    return {"type": "string", "enum": list(CHANNEL_WORDS), "description": "%s: %s" % (description, fits)}


CLOCK = {"type": "string", "pattern": r"^([01]\d|2[0-3]):[0-5]\d$"}
STEP_TIME = {"description": "The time it starts (HH:MM, 24 hours, the team's time zone). It needs a due date. "
                            "Left out, the time stays as it is.", **CLOCK}
STEP_TYPE = {"type": "string", "enum": STEP_TYPES,
             "description": "What kind of step it is. Left out, the type stays as it is (a new step is a message)."}
SLUG = {"type": "string", "minLength": 1, "description": "The organisation's slug, as binder.find shows it."}
UPDATED_AT = {"type": "string", "minLength": 1,
              "description": "The record's updated_at, exactly as binder.org showed it."}
TEXT = {"type": "string", "minLength": 1}
CLEARABLE = {"type": ["string", "null"], "description": "Or null to clear it."}
ORG_FIELDS = {
    "website": dict(TEXT, description="Its website, https://... Not for a referrer: a referrer is a person."),
    # Binder's own list (binder/statuses.py, SECTORS); the MCP package does not import Binder, so it is copied here.
    "sector": {"type": "string", "enum": ["manufacturing", "consulting", "technology", "retail_ecommerce",
                                          "healthcare", "construction_installations", "finance"],
               "description": "Its sector, the nearest of Binder's. Not for a referrer: a referrer is a person."},
    "location": dict(TEXT, description="Where it is: a city, a country."),
    "works_at": dict(TEXT, description="Where the person works. Referrers only: a referrer is a person."),
    "source": dict(TEXT, description="How it came to us, in a few words."),
    "summary": dict(TEXT, description="Where things stand with it, in a few sentences."),
    "owner_email": dict(TEXT, description="Who handles it: a team member's email."),
    "value_estimate": {"type": "number", "description": "What the work could be worth, a number. Not for a referrer: a referrer is a person and has no value."},
    "tags": {"type": "array", "items": TEXT, "description": "Short labels."},
    "introduced_by": dict(TEXT, description="The slug of the referrer or partner who introduced it (binder.find "
                                            "or binder.people gives it)."),
}
CONTACT_FIELDS = {
    "role": dict(TEXT, description="Their role there."),
    "email": dict(TEXT, description="Their email."),
    "phone": dict(TEXT, description="Their phone number."),
    "linkedin_url": dict(TEXT, description="Their LinkedIn profile, https://..."),
    "notes": dict(TEXT, description="Anything worth keeping about them."),
    # Binder's own list (binder/statuses.py, CHANNELS); the MCP package does not import Binder, so it is copied here.
    "preferred_channel": {"type": ["string", "null"], "enum": ["whatsapp", "email", "linkedin", "phone", None],
                          "description": "The one channel they answer: whatsapp, email, linkedin or phone. "
                                         "Or null to clear it."},
    # Binder's own list (binder/statuses.py, LANGUAGES), copied for the same reason.
    "preferred_language": {"type": ["string", "null"], "enum": ["pt", "en", "fr", None],
                           "description": "The language to write to them in: pt (European Portuguese), en or fr. "
                                          "Or null to clear it."},
    "is_primary": {"type": "boolean", "description": "The main contact there."},
    "connector": {"type": "boolean", "description": "A key person: someone who opens doors, to thank and keep close."},
}


class Failed(Exception):
    """A plain sentence for the model, with Binder's status when it answered with one."""

    def __init__(self, message: str, status: Optional[int] = None):
        super().__init__(message)
        self.status = status


UNREADABLE = "Binder gave an answer this tool could not read. Try again later."


def _obj(props: Dict[str, Any], required: List[str]) -> Dict[str, Any]:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


TOOLS = [
    types.Tool(name="find", annotations=READ, input_schema=_obj(
        {"query": {"type": "string", "minLength": 1, "description": "Words to look for."},
         "kind": {"type": "string", "enum": KINDS, "description": "Only organisations of this kind."}}, ["query"]),
        description="Find organisations in Binder by name, or by a contact, a logged interaction or a research "
                    "brief that mentions the words. Gives each one's slug, kind and stage."),
    types.Tool(name="org", annotations=READ, input_schema=_obj({"slug": SLUG}, ["slug"]),
               description="Read one organisation: its record, stage, next step, contacts (with their ids and the "
                           "channel and language each prefers, so read them before drafting outreach) and "
                           "the last five interactions. Also gives updated_at, which binder.move and "
                           "binder.next_step need, and every planned step in full with its id, due date, time and "
                           "type (binder.edit_step takes the id)."),
    types.Tool(name="pipeline", annotations=READ, input_schema=_obj(
        {"kind": {"type": "string", "enum": KINDS, "description": "Which pipeline (default lead)."}}, []),
        description="The pipeline: every open lead (or the clients, partners or referrers) grouped by stage, "
                    "with each one's next step, when it is due (with its time) and its type."),
    types.Tool(name="people", annotations=READ, input_schema=_obj(
        {"query": {"type": "string", "description": "Only people whose name, role or organisation matches."}}, []),
        description="The key people: the connectors to thank and keep close, and each referrer's own person, "
                    "with when we last spoke to them."),
    types.Tool(name="ref", annotations=READ, input_schema=_obj({
        "kind": {"type": "string", "enum": ["org"], "description": "What the reference names: org."},
        "id": {"type": "string", "minLength": 1, "description": "The record's id: an organisation's slug."}},
        ["kind", "id"]),
        description="What a reference to Binder names (binder:org/<slug>), as JSON for the Offdesk core: its "
                    "title, a link and a one-line summary, or missing."),
    types.Tool(name="log", annotations=WRITE, input_schema=_obj({
        "slug": SLUG,
        "type": {"type": "string", "enum": TYPES},
        "channel": _channel("How it happened"),
        "summary": {"type": "string", "minLength": 1, "description": "What happened, in a few sentences."},
        "happened_at": {"type": "string", "description": "When, as an ISO date-time with a time zone; "
                                                         "default now."},
        "next_step": {"type": "string", "minLength": 1,
                      "description": "The next step this interaction leads to, if any. It is added as a planned "
                                     "step, after any already planned, and kept on the interaction."},
        "next_step_due": DATE,
        "next_step_time": STEP_TIME,
        "next_step_type": STEP_TYPE,
        "next_step_channel": _channel("How the next step happens", step=True),
        "contact_ids": {"type": "array", "items": {"type": "integer"},
                        "description": "The ids (#n in binder.org) of the contacts it was with."}},
        ["slug", "type", "summary"]),
        description="Log an interaction (a call, an email, a meeting, a message such as a WhatsApp or LinkedIn one, "
                    "or a note) on an organisation. A next step given with it becomes a planned step, with its due "
                    "date, time and type, for the same contacts."),
    types.Tool(name="next_step", annotations=WRITE, input_schema=_obj({
        "slug": SLUG,
        "next_step": {"type": ["string", "null"], "description": "The next step, or null to clear it."},
        "due": {"anyOf": [DATE, {"type": "null"}], "description": "When it is due (YYYY-MM-DD), or null."},
        "time": {"anyOf": [CLOCK, {"type": "null"}], "description": STEP_TIME["description"] + " Null clears it."},
        "type": STEP_TYPE,
        "channel": _channel("How the step happens", clearable=True, step=True),
        "updated_at": UPDATED_AT}, ["slug", "next_step", "updated_at"]),
        description="Set an organisation's next step, when it is due, and optionally its time and type. A record "
                    "can have several planned steps; this changes the first one (the earliest due), or adds one "
                    "when there are none. Clearing it with null removes that step, and the planned step after it "
                    "becomes the next. A later step is binder.edit_step."),
    types.Tool(name="edit_step", annotations=WRITE, input_schema=_obj({
        "id": {"type": "integer", "description": "The step's id (shown as \"step N\" in binder.org)."},
        "text": dict(TEXT, description="What the step is."),
        "due": {"anyOf": [DATE, {"type": "null"}], "description": "When it is due (YYYY-MM-DD), or null."},
        "time": {"anyOf": [CLOCK, {"type": "null"}], "description": STEP_TIME["description"] + " Null clears it."},
        "type": STEP_TYPE,
        "channel": _channel("How the step happens", clearable=True, step=True),
        "updated_at": {"type": "string", "minLength": 1,
                       "description": "The step's updated_at, exactly as binder.org showed it beside the step."}},
        ["id", "updated_at"]),
        description="Change one planned step of an organisation, the next one or a later one, by its id and "
                    "updated_at from binder.org. Give only what changes."),
    types.Tool(name="move", annotations=WRITE, input_schema=_obj({
        "slug": SLUG,
        "status": {"type": "string", "description": "The new stage, one of its kind's (binder.pipeline lists "
                                                    "them). For a lead, won makes it an active client."},
        "updated_at": UPDATED_AT}, ["slug", "status", "updated_at"]),
        description="Move an organisation to another stage of its pipeline."),
    types.Tool(name="add_org", annotations=WRITE, input_schema=_obj(dict({
        "name": dict(TEXT, description="Its name."),
        "kind": {"type": "string", "enum": KINDS, "description": "What it is to us (default lead)."},
        "next_step": dict(TEXT, description="The next step, if one is agreed."),
        "next_step_due": DATE,
        "next_step_time": STEP_TIME,
        "next_step_type": STEP_TYPE,
        "next_step_channel": _channel("How the next step happens", step=True)}, **ORG_FIELDS), ["name"]),
        description="Add an organisation to Binder: a new lead (the default), client, partner or referrer, with "
                    "what is known about it. Call binder.find first: it refuses a name Binder already has."),
    types.Tool(name="edit_org", annotations=WRITE, input_schema=_obj(dict({
        "slug": SLUG, "updated_at": UPDATED_AT,
        "name": dict(TEXT, description="Its new name.")},
        **{k: dict(v, type=[v["type"], "null"], description=v["description"] + " Null clears it.",
                   **({"enum": v["enum"] + [None]} if "enum" in v else {}))
           for k, v in ORG_FIELDS.items()}), ["slug", "updated_at"]),
        description="Change an organisation's details: its name, website, sector, location, source, "
                    "summary, who handles it, its value estimate (not for a referrer), where a referrer works "
                    "(works_at, referrers only), tags or who introduced it. Give only what changes. Its kind "
                    "cannot change between person (referrer) and company (lead, client, partner). Its stage is "
                    "binder.move and its next step binder.next_step."),
    types.Tool(name="add_contact", annotations=WRITE, input_schema=_obj(dict({
        "slug": SLUG, "name": dict(TEXT, description="Their name.")}, **CONTACT_FIELDS), ["slug", "name"]),
        description="Add a contact (a person) to an organisation."),
    types.Tool(name="edit_contact", annotations=WRITE, input_schema=_obj(dict({
        "id": {"type": "integer", "description": "The contact's id (#n in binder.org)."},
        "name": dict(TEXT, description="Their new name.")}, **CONTACT_FIELDS), ["id"]),
        description="Change a contact's details. Give only what changes."),
]
TOOL_NAMES = {t.name for t in TOOLS}


def _cut(text: Optional[str], n: Optional[int] = MAX_TEXT) -> str:
    text = " ".join((text or "").split())
    return text if n is None or len(text) <= n else text[: n - 1] + "…"


def _name(o: Dict[str, Any]) -> str:
    return "%s (%s)" % (o["name"], o["slug"])


def _words(kind: Optional[str], channel: Optional[str]) -> Optional[str]:
    return CHANNEL_WORDS.get(channel or "", kind)


def _a(words: str) -> str:
    return "%s %s" % ("an" if words[0].lower() in "aeiou" else "a", words)


def _when(due: Optional[str], time: Optional[str], kind: Optional[str], detail: bool = True) -> str:
    """", due 2026-12-10 16:00 (call)": what follows a step's words. The time and type only when `detail`."""
    out = ", due %s" % due if due else ""
    if detail:
        out += " %s" % time if time and due else ""
        out += " (%s)" % kind if kind else ""
    return out


def _next(o: Dict[str, Any], cut: Optional[int] = 120, detail: bool = True) -> str:
    if not o.get("next_step"):
        return "no next step"
    st = (o.get("steps") or [{}])[0]
    return "next: %s%s" % (_cut(o["next_step"], cut),
                           _when(o.get("next_step_due"), st.get("start_time"),
                                 _words(st.get("type"), st.get("channel")), detail))


def _step_id(st: Dict[str, Any]) -> str:
    """"step 12, updated_at ...": what binder.edit_step takes."""
    return "step %d, updated_at %s" % (st["id"], st["updated_at"])


def _step(st: Dict[str, Any]) -> str:
    """One planned step, in full: "Book the workshop, due 2026-12-20 10:00 (call)"."""
    return "%s%s" % (_cut(st["text"], None) or "(no words)", _when(st.get("due"), st.get("start_time"),
                                                         _words(st.get("type"), st.get("channel"))))


class Binder:
    """Binder's HTTP API, called with one call's token."""

    def __init__(self, http: httpx.AsyncClient, token: str):
        self.http, self.token = http, token

    async def request(self, method: str, path: str, **kw) -> Any:
        headers = {"Authorization": "Bearer " + self.token, "X-Binder": "1"}
        try:
            r = await self.http.request(method, path, headers=headers, **kw)
        except httpx.HTTPError:
            raise Failed("Binder did not answer. Try again later.") from None
        if r.status_code < 400:
            try:
                return r.json() if r.content else None
            except ValueError:
                raise Failed(UNREADABLE) from None
        try:
            body = r.json()
        except ValueError:
            body = None
        detail = body.get("detail") if isinstance(body, dict) else None
        if isinstance(detail, list):   # a list of {loc, msg}: name the first
            first = detail[0] if detail and isinstance(detail[0], dict) else {}
            detail = "%s: %s" % (".".join(str(p) for p in first.get("loc", [])[1:]) or "request", first.get("msg", ""))
        detail = _cut(detail, 160) if isinstance(detail, str) else ""
        if r.status_code == 409:
            raise Failed("It changed since you read it; read it again with binder.org and use its new updated_at.")
        if r.status_code == 401:
            raise Failed("Binder refused the call: %s" % (detail or "not signed in"))
        raise Failed(detail or "Binder answered %d" % r.status_code, status=r.status_code)

    async def org(self, slug: str) -> Dict[str, Any]:
        return await self.request("GET", "/api/orgs/by-slug/%s" % quote(slug, safe=""))


async def find(b: Binder, args: Dict[str, Any]) -> str:
    hits = await b.request("GET", "/api/search", params={"q": args["query"][:200]})
    kind = args.get("kind")
    found: Dict[str, Dict[str, Any]] = {}
    for h in hits:
        if kind and h["org_kind"] != kind:
            continue
        o = found.setdefault(h["org_slug"], {"name": h["org_name"], "slug": h["org_slug"], "kind": h["org_kind"],
                                             "status": h["org_status"], "why": []})
        if h["kind"] != "org":
            what = {"contact": "contact", "interaction": "interaction", "research": "research brief"}.get(h["kind"],
                                                                                                         h["kind"])
            line = "%s %s" % (what, _cut(h["title"], 80))
            if line not in o["why"]:
                o["why"].append(line)
    if not found:
        return 'Nothing in Binder matches "%s".' % args["query"]
    lines = ['%d organisation(s) match "%s":' % (len(found), args["query"])]
    for o in list(found.values())[:MAX_ROWS]:
        why = "; matched %s" % ", ".join(o["why"][:3]) if o["why"] else ""
        lines.append("- %s: %s, %s%s" % (_name(o), o["kind"], o["status"], why))
    return "\n".join(lines)


async def org(b: Binder, args: Dict[str, Any]) -> str:
    o = await b.org(args["slug"])
    contacts = await b.request("GET", "/api/orgs/%d/contacts" % o["id"])
    interactions = await b.request("GET", "/api/orgs/%d/interactions" % o["id"])
    lines = [_name(o), "Kind: %s. Stage: %s." % (o["kind"], o["status"])]
    if o.get("owner_email"):
        lines.append("Handled by: %s" % o["owner_email"])
    steps = o.get("steps") or []
    lines.append("Next step (%s): %s" % (_step_id(steps[0]), _step(steps[0])) if steps else "Next step: none")
    if steps[1:]:
        lines.append("Planned after it:")
        lines.extend("- %s: %s" % (_step_id(st), _step(st)) for st in steps[1:][:MAX_ROWS])
    for label, key in (("Value estimate", "value_estimate"), ("Website", "website"), ("Sector", "sector"),
                       ("Location", "location"), ("Source", "source"), ("Last contact", "last_contact")):
        if o.get(key) not in (None, ""):
            lines.append("%s: %s" % (label, str(o[key])[:10] if key == "last_contact" else o[key]))
    if o.get("tags"):
        lines.append("Tags: %s" % ", ".join(o["tags"]))
    if o.get("introduced_by"):
        i = o["introduced_by"]
        lines.append("Introduced by: %s, a %s" % (_name(i), i["kind"]))
    if o.get("introduced"):
        lines.append("Introduced: %s" % ", ".join(_name(i) for i in o["introduced"][:10]))
    if o.get("works_at"):
        lines.append("Works at: %s" % o["works_at"])
    if o.get("summary"):
        lines.append("Summary: %s" % _cut(o["summary"], 600))
    lines.append("updated_at: %s (give it to binder.move or binder.next_step)" % o["updated_at"])
    lines.append("")
    if contacts:
        lines.append("Contacts:")
        for c in contacts[:MAX_ROWS]:
            bits = [x for x in (c.get("role"), c.get("email"), c.get("phone")) if x]
            if c.get("preferred_channel"):
                bits.append("prefers %s" % c["preferred_channel"])
            if c.get("preferred_language"):
                bits.append("writes in %s" % c["preferred_language"])
            if c.get("is_primary"):
                bits.append("primary")
            if c.get("connector") or c.get("is_referrer"):
                bits.append("key person")
            lines.append("- #%d %s%s" % (c["id"], c["name"], ", " + ", ".join(bits) if bits else ""))
        if len(contacts) > MAX_ROWS:
            lines.append("… and %d more contacts, not shown." % (len(contacts) - MAX_ROWS))
    else:
        lines.append("No contacts.")
    if interactions:
        lines.append("Last interactions (%d of %d):" % (min(LAST, len(interactions)), len(interactions)))
        for i in interactions[:LAST]:
            nxt = "; next: %s" % _cut(i["next_step"], 120) if i.get("next_step") else ""
            lines.append("- %s %s by %s: %s%s" % (i["happened_at"][:10], _words(i["type"], i.get("channel")),
                                                  i["author_email"],
                                                  _cut(i["summary"]), nxt))
    else:
        lines.append("Nothing logged yet.")
    return "\n".join(lines)


async def pipeline(b: Binder, args: Dict[str, Any]) -> str:
    kind = args.get("kind") or "lead"
    meta = await b.request("GET", "/api/meta")
    stages = meta["open_lead_statuses"] if kind == "lead" else meta["%s_statuses" % kind]
    orgs = await b.request("GET", "/api/orgs", params={"kind": kind})
    if not orgs:
        return "No %s in Binder yet." % kind
    lines = ["The %s pipeline, by stage (in order: %s):" % (kind, ", ".join(stages))]
    others: Dict[str, int] = {}
    for stage in stages:
        here = sorted((o for o in orgs if o["status"] == stage),
                      key=lambda o: (o.get("next_step_due") or "9999", o["name"].lower()))
        if not here:
            continue
        lines.append("%s (%d):" % (stage, len(here)))
        for o in here[:MAX_ROWS]:
            bits = [_next(o)]
            if o.get("owner_email"):
                bits.append("handled by %s" % o["owner_email"])
            if o.get("last_contact"):
                bits.append("last contact %s" % o["last_contact"][:10])
            if o.get("value_estimate") is not None:
                bits.append("value %g" % o["value_estimate"])
            lines.append("- %s: %s" % (_name(o), "; ".join(bits)))
    for o in orgs:
        if o["status"] not in stages:
            others[o["status"]] = others.get(o["status"], 0) + 1
    if others:
        lines.append("Not open: %s." % ", ".join("%d %s" % (n, s) for s, n in sorted(others.items())))
    return "\n".join(lines)


async def people(b: Binder, args: Dict[str, Any]) -> str:
    params = {"q": args["query"][:200]} if args.get("query") else {}
    found = await b.request("GET", "/api/people", params=params)
    if not found:
        return "No key people match." if params else "No key people in Binder yet."
    lines = ["Key people (%d):" % len(found)]
    for p in found[:MAX_ROWS]:
        where = "%s at %s" % (p["role"], _name({"name": p["org_name"], "slug": p["org_slug"]})) if p.get("role") \
            else _name({"name": p["org_name"], "slug": p["org_slug"]})
        bits = [where]
        if p.get("referrer"):
            bits.append("a referrer, who brought in %d" % p.get("introduced_count", 0))
        if p.get("email"):
            bits.append(p["email"])
        bits.append("last contact %s" % (p["last_contact"][:10] if p.get("last_contact") else "never"))
        lines.append("- #%d %s: %s" % (p["id"], p["name"], "; ".join(bits)))
    return "\n".join(lines)


KIND_NAMES = {"lead": "Lead", "client": "Client", "partner": "Partner", "referrer": "Referrer"}


async def ref(b: Binder, args: Dict[str, Any]) -> str:
    try:
        o = await b.org(args["id"])
    except Failed as e:
        if getattr(e, "status", None) == 404:
            return json.dumps({"missing": True})
        raise
    web = os.environ.get("BINDER_WEB_URL", "").strip().rstrip("/")
    summary = "%s, stage %s" % (KIND_NAMES.get(o["kind"], o["kind"]), o["status"])
    if o.get("next_step"):
        summary += "; " + _next(o, detail=False)
    return json.dumps({"title": o["name"], "url": "%s/o/%s" % (web, quote(o["slug"], safe="")) if web else "",
                       "summary": _cut(summary, 200)})


async def log(b: Binder, args: Dict[str, Any]) -> str:
    extras = ("next_step_time", "next_step_type", "next_step_channel")
    if any(args.get(k) for k in extras) and not args.get("next_step"):
        raise Failed("next_step_time, next_step_type and next_step_channel need a next_step.")
    if args.get("next_step_time") and not args.get("next_step_due"):
        raise Failed("next_step_time needs a next_step_due.")
    o = await b.org(args["slug"])
    body = {k: args[k] for k in ("type", "channel", "summary", "happened_at", "next_step", "next_step_due", "contact_ids")
            if args.get(k) is not None}
    i = await b.request("POST", "/api/orgs/%d/interactions" % o["id"], json=body)
    said = "Logged %s on %s, %s." % (_a(_words(i["type"], i.get("channel"))), _name(o), i["happened_at"][:10])
    if not args.get("next_step"):
        return said
    step = {"text": args["next_step"], "due": args.get("next_step_due"), "start_time": args.get("next_step_time"),
            "contact_ids": args.get("contact_ids") or []}
    if args.get("next_step_type"):
        step["type"] = args["next_step_type"]
    if args.get("next_step_channel"):
        step["channel"] = args["next_step_channel"]
    try:
        st = await b.request("POST", "/api/orgs/%d/steps" % o["id"], json=step)
    except Failed as e:
        # the interaction is saved: say so, so it is not logged twice
        return "%s The next step was not planned: %s" % (said, e)
    return "%s Planned %s: %s." % (said, _step_id(st), _step(st))


async def next_step(b: Binder, args: Dict[str, Any]) -> str:
    o = await b.org(args["slug"])
    body: Dict[str, Any] = {"updated_at": args["updated_at"], "next_step": args.get("next_step")}
    if "due" in args:
        body["next_step_due"] = args["due"]
    if "time" in args:
        body["next_step_time"] = args["time"]
    if "type" in args:
        body["next_step_type"] = args["type"]
    if "channel" in args:
        body["next_step_channel"] = args["channel"]
    o = await b.request("PATCH", "/api/orgs/%d" % o["id"], json=body)
    return "%s: %s. updated_at: %s" % (_name(o), _next(o, cut=None), o["updated_at"])


async def edit_step(b: Binder, args: Dict[str, Any]) -> str:
    names = {"text": "text", "due": "due", "time": "start_time", "type": "type", "channel": "channel"}
    body = {names[k]: v for k, v in args.items() if k in names}
    if not body:
        raise Failed("Nothing to change: give its text, due, time, type or channel.")
    st = await b.request("PATCH", "/api/steps/%d" % args["id"], json=dict(body, updated_at=args["updated_at"]))
    return "Changed %s on %s: %s." % (", ".join(k for k in args if k not in ("id", "updated_at")), _step_id(st),
                                      _step(st))


async def move(b: Binder, args: Dict[str, Any]) -> str:
    before = await b.org(args["slug"])
    o = await b.request("PATCH", "/api/orgs/%d" % before["id"],
                        json={"updated_at": args["updated_at"], "status": args["status"]})
    if args["status"] == "won":
        said = "%s won: it is now an active client" % _name(o)
    else:
        said = "%s moved from %s to %s" % (_name(o), before["status"], o["status"])
    return "%s. updated_at: %s" % (said, o["updated_at"])


async def _introducer(b: Binder, args: Dict[str, Any], body: Dict[str, Any]) -> None:
    if "introduced_by" in args:
        slug = args["introduced_by"]
        body["introduced_by_id"] = None if slug is None else (await b.org(slug))["id"]


async def add_org(b: Binder, args: Dict[str, Any]) -> str:
    name = " ".join(args["name"].split())
    same = [o for o in await b.request("GET", "/api/orgs", params={"q": name})
            if o["name"].strip().lower() == name.lower()]
    if same:
        raise Failed("Binder already has %s; read it with binder.org rather than adding it again." % _name(same[0]))
    body = {k: v for k, v in args.items() if k != "introduced_by"}
    body["name"] = name
    await _introducer(b, args, body)
    o = await b.request("POST", "/api/orgs", json=body)
    return "Added %s to Binder: %s, %s. updated_at: %s" % (_name(o), o["kind"], o["status"], o["updated_at"])


async def edit_org(b: Binder, args: Dict[str, Any]) -> str:
    o = await b.org(args["slug"])
    body = {k: v for k, v in args.items() if k not in ("slug", "introduced_by")}
    await _introducer(b, args, body)
    if len(body) == 1:
        raise Failed("Nothing to change: give one of its details.")
    o = await b.request("PATCH", "/api/orgs/%d" % o["id"], json=body)
    what = ", ".join(k for k in args if k not in ("slug", "updated_at"))
    return "Changed %s on %s. updated_at: %s" % (what, _name(o), o["updated_at"])


async def add_contact(b: Binder, args: Dict[str, Any]) -> str:
    o = await b.org(args["slug"])
    c = await b.request("POST", "/api/orgs/%d/contacts" % o["id"], json={k: v for k, v in args.items() if k != "slug"})
    return "Added #%d %s to %s." % (c["id"], c["name"], _name(o))


async def edit_contact(b: Binder, args: Dict[str, Any]) -> str:
    body = {k: v for k, v in args.items() if k != "id"}
    if not body:
        raise Failed("Nothing to change: give one of their details.")
    now = await b.request("GET", "/api/contacts/%d" % args["id"])
    c = await b.request("PATCH", "/api/contacts/%d" % args["id"], json=dict(body, updated_at=now["updated_at"]))
    return "Changed %s on #%d %s." % (", ".join(body), c["id"], c["name"])


HANDLERS: Dict[str, Callable[[Binder, Dict[str, Any]], Awaitable[str]]] = {
    "find": find, "org": org, "pipeline": pipeline, "people": people, "ref": ref,
    "log": log, "next_step": next_step, "edit_step": edit_step, "move": move,
    "add_org": add_org, "edit_org": edit_org, "add_contact": add_contact, "edit_contact": edit_contact,
}


def _fits(value: Any, schema: Dict[str, Any]) -> bool:
    """The few JSON Schema rules these tools use: type (one or a list), enum, pattern, minLength, items, anyOf."""
    if value is None and "null" not in ([schema.get("type")] if isinstance(schema.get("type"), str)
                                        else schema.get("type") or []) and "anyOf" not in schema:
        return False
    if "anyOf" in schema:
        return any(_fits(value, s) for s in schema["anyOf"])
    types_ = schema.get("type")
    types_ = [types_] if isinstance(types_, str) else types_ or []
    ok = {"string": lambda v: isinstance(v, str), "null": lambda v: v is None,
          "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
          "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
          "boolean": lambda v: isinstance(v, bool),
          "array": lambda v: isinstance(v, list)}
    if types_ and not any(ok[t](value) for t in types_):
        return False
    if isinstance(value, str):
        if "enum" in schema and value not in schema["enum"]:
            return False
        if "pattern" in schema and not re.match(schema["pattern"], value):
            return False
        if len(value) < schema.get("minLength", 0):
            return False
    if isinstance(value, list) and "items" in schema:
        return all(_fits(v, schema["items"]) for v in value)
    return True


def _check(name: str, args: Dict[str, Any]) -> None:
    tool = next(t for t in TOOLS if t.name == name)
    schema = tool.input_schema
    missing = [k for k in schema["required"] if k not in args]
    if missing:
        raise Failed("Missing %s." % ", ".join(missing))
    extra = [k for k in args if k not in schema["properties"]]
    if extra:
        raise Failed("Unknown argument %s." % ", ".join(extra))
    for key, value in args.items():
        prop = schema["properties"][key]
        if not _fits(value, prop):
            allowed = " (one of %s)" % ", ".join(v for v in prop["enum"] if v) if "enum" in prop else ""
            raise Failed("%s is not valid%s; see the tool's schema." % (key, allowed))


def _result(text: str, error: bool = False) -> types.CallToolResult:
    return types.CallToolResult(content=[types.TextContent(type="text", text=text)], is_error=error)


def make_server(http: httpx.AsyncClient) -> Server:
    async def list_tools(ctx, params) -> types.ListToolsResult:
        return types.ListToolsResult(tools=TOOLS)

    async def call_tool(ctx, params: types.CallToolRequestParams) -> types.CallToolResult:
        name, args = params.name, dict(params.arguments or {})
        if name not in HANDLERS:
            return _result("No tool %r in Binder." % name, error=True)
        token = (ctx.meta or {}).get("offdesk/token")
        if not isinstance(token, str) or not token:
            return _result("No Offdesk token on this call: Binder acts only for the person the core names.",
                           error=True)
        try:
            _check(name, args)
            return _result(await HANDLERS[name](Binder(http, token), args))
        except Failed as e:
            return _result(str(e), error=True)
        except (KeyError, TypeError, ValueError, AttributeError, IndexError):
            # Binder answered with a shape this tool does not expect: a short sentence, never the exception.
            return _result(UNREADABLE, error=True)

    return Server("binder", on_list_tools=list_tools, on_call_tool=call_tool)


async def _serve() -> None:
    url = os.environ.get("BINDER_URL", DEFAULT_URL).rstrip("/")
    async with httpx.AsyncClient(base_url=url, timeout=30) as http:
        server = make_server(http)
        async with stdio_server() as (read, write):
            await server.run(read, write, server.create_initialization_options())


def main() -> None:
    anyio.run(_serve)
