"""What the two kinds of calendar feed hold (binder/ics.py writes them, binder/api/calfeeds.py serves them).

A meeting here is a meeting or a video call.

Actions, one feed per person: every open planned step on the records that person owns, all kinds, except meetings on
leads and clients, which are in the Meetings feed. A step with a start time is a timed event of its length, one without a time is all-day on its due date.
Undated steps are left out.

Meetings, one shared feed: open meeting steps and logged meetings, on leads and clients only, from WINDOW_DAYS ago
onward. A step with a start time is a timed event of its length (`start_time` and `duration_minutes`, in the team's
zone), one without a time is all-day; a logged meeting runs 30 minutes from when it happened."""

import datetime
import hashlib
import hmac
import sqlite3
import zoneinfo
from typing import Dict, List, Optional

from .. import ics
from . import steps as step_rows

WINDOW_DAYS = 180
LOGGED_MINUTES = 30
TOKEN_LENGTH = 32  # hex digits, 128 bits


def token(secret: str, feed_id: str) -> str:
    """The secret part of a feed's address: an HMAC of its id, so nothing needs storing."""
    return hmac.new(secret.encode(), feed_id.encode(), hashlib.sha256).hexdigest()[:TOKEN_LENGTH]


def actions_id(email: str) -> str:
    return "actions:%s" % email.lower()


MEETINGS_ID = "meetings"
# A meeting or a video call, for a table alias. `IS` so that a call with no channel is false rather than unknown.
IS_MEETING = "({0}.type = 'meeting' OR ({0}.type = 'call' AND {0}.channel IS 'video'))"


def feed_for_token(conn: sqlite3.Connection, secret: str, owners, given: str) -> Optional[str]:
    """The id of the feed `given` opens (`meetings` or `actions:<email>`), or None. Every candidate is compared, in
    constant time, whatever the first answer was."""
    if not secret:
        return None
    emails = {e.lower() for e, _ in owners}
    emails.update(r[0] for r in conn.execute("SELECT DISTINCT owner_email FROM organisations WHERE owner_email IS NOT NULL"))
    found = None
    for feed_id in [MEETINGS_ID] + [actions_id(e) for e in sorted(emails)]:
        if hmac.compare_digest(token(secret, feed_id).encode(), given.encode()):
            found = feed_id
    return found


def _url(base: str, slug: str) -> str:
    return "%s/o/%s" % (base.rstrip("/"), slug)


def _stamp(value: str) -> str:
    return ics.utc(value)


def _step_event(r: sqlite3.Row, title: str, desc: str, url: str, zone: zoneinfo.ZoneInfo) -> str:
    """One step as an event: timed in `zone` when it has a start time (lasting its duration, or the default), else
    all-day on its due date."""
    uid, stamp = "step-%d@binder" % r["id"], _stamp(r["updated_at"])
    if not r["start_time"]:
        return ics.event(uid, stamp, title, desc, url, date=r["due"])
    begin = datetime.datetime.combine(datetime.date.fromisoformat(r["due"]),
                                      datetime.time.fromisoformat(r["start_time"]), tzinfo=zone)
    finish = begin + datetime.timedelta(minutes=r["duration_minutes"] or step_rows.DEFAULT_MINUTES)
    return ics.event(uid, stamp, title, desc, url, start=ics.stamp(begin), end=ics.stamp(finish))


def actions(conn: sqlite3.Connection, email: str, name: str, base_url: str, tz: str) -> str:
    zone = zoneinfo.ZoneInfo(tz)
    events = []
    for r in conn.execute(
            "SELECT s.id, s.type, s.channel, s.text, s.due, s.start_time, s.duration_minutes, s.updated_at, "
            "o.id AS org_id, o.slug FROM steps s "
            "JOIN organisations o ON o.id = s.org_id WHERE o.owner_email = ? AND (NOT %s OR o.kind IN ('partner', 'referrer')) "
            "AND s.due IS NOT NULL AND o.status <> 'dropped' ORDER BY s.due, s.id" % IS_MEETING.format("s"), (email.lower(),)):
        text = r["text"].strip()
        url = _url(base_url, r["slug"])
        events.append(_step_event(r, step_rows.title(conn, r["type"], r["org_id"], r["id"], r["channel"]),
                                  "%s\n%s" % (text, url) if text else url, url, zone))
    return ics.calendar("Binder · Actions · %s" % name, events)


def meetings(conn: sqlite3.Connection, base_url: str, tz: str, today: Optional[datetime.date] = None) -> str:
    zone = zoneinfo.ZoneInfo(tz)
    now = datetime.datetime.now(zone)
    today = today or now.date()
    since = today - datetime.timedelta(days=WINDOW_DAYS)
    events = []  # type: List[Dict[str, str]]
    for r in conn.execute(
            "SELECT s.id, s.type, s.channel, s.text, s.due, s.start_time, s.duration_minutes, s.updated_at, o.id AS org_id, o.slug "
            "FROM steps s JOIN organisations o ON o.id = s.org_id WHERE %s AND s.due IS NOT NULL "
            "AND s.due >= ? AND o.kind IN ('lead', 'client') AND o.status <> 'dropped' ORDER BY s.due, s.id" % IS_MEETING.format("s"),
            (since.isoformat(),)):
        text = r["text"].strip()
        title = step_rows.title(conn, r["type"], r["org_id"], r["id"], r["channel"])
        url = _url(base_url, r["slug"])
        events.append(_step_event(r, title, "%s\n%s" % (text, url) if text else url, url, zone))
    oldest = datetime.datetime.combine(since, datetime.time(), tzinfo=zone).astimezone(datetime.timezone.utc)
    for r in conn.execute(
            "SELECT i.id, i.type, i.channel, i.summary, i.happened_at, i.updated_at, o.id AS org_id, o.slug FROM interactions i "
            "JOIN organisations o ON o.id = i.org_id WHERE %s AND i.happened_at >= ? "
            "AND o.kind IN ('lead', 'client') ORDER BY i.happened_at, i.id" % IS_MEETING.format("i"),
            (oldest.isoformat(timespec="microseconds"),)):
        begin = datetime.datetime.fromisoformat(r["happened_at"])
        url = _url(base_url, r["slug"])
        events.append(ics.event("interaction-%d@binder" % r["id"], _stamp(r["updated_at"]),
                                step_rows.title(conn, r["type"], r["org_id"], channel=r["channel"]),
                                "%s\n%s" % (r["summary"].strip(), url), url, start=ics.stamp(begin),
                                end=ics.stamp(begin + datetime.timedelta(minutes=LOGGED_MINUTES))))
    return ics.calendar("Binder · Lead and client meetings", events)
