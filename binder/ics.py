"""A minimal iCalendar (RFC 5545) writer for the read-only feeds (binder/repo/calfeeds.py): text escaping, CRLF line
ends and folding at 75 octets. Times are written in UTC, so a daylight-saving change never needs a VTIMEZONE."""

import datetime
from typing import Dict, Iterable, List, Optional

LIMIT = 75


def escape(text: str) -> str:
    """A TEXT value: backslash, semicolon, comma and line breaks escaped, other control characters dropped."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = "".join(c for c in text if c == "\n" or ord(c) >= 32)
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def fold(line: str) -> List[str]:
    """Splits a content line into physical lines of at most 75 octets, each continuation starting with one space.
    Never splits a UTF-8 character."""
    out = []  # type: List[str]
    cur, size = "", 0
    for ch in line:
        n = len(ch.encode("utf-8"))
        if size + n > (LIMIT if not out else LIMIT - 1):
            out.append(cur)
            cur, size = "", 0
        cur += ch
        size += n
    out.append(cur)
    return [out[0]] + [" " + p for p in out[1:]]


def utc(value: str) -> str:
    """An ISO date-time with a zone, as 20261220T143000Z."""
    d = datetime.datetime.fromisoformat(value).astimezone(datetime.timezone.utc)
    return d.strftime("%Y%m%dT%H%M%SZ")


def stamp(d: datetime.datetime) -> str:
    return d.astimezone(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def day(value: str) -> str:
    return value.replace("-", "")


def event(uid: str, dtstamp: str, summary: str, description: str = "", url: str = "",
          start: Optional[str] = None, end: Optional[str] = None, date: Optional[str] = None) -> Dict[str, str]:
    """One VEVENT as property lines (already escaped, not folded). Timed with `start` and `end` (UTC, from `utc`), or
    all-day on `date` (YYYY-MM-DD)."""
    props = {"UID": uid, "DTSTAMP": dtstamp}
    if date is not None:
        nxt = (datetime.date.fromisoformat(date) + datetime.timedelta(days=1)).isoformat()
        props["DTSTART;VALUE=DATE"], props["DTEND;VALUE=DATE"] = day(date), day(nxt)
    else:
        props["DTSTART"], props["DTEND"] = start or "", end or ""
    props["SUMMARY"] = escape(summary)
    if description:
        props["DESCRIPTION"] = escape(description)
    if url:
        props["URL"] = url
    return props


def calendar(name: str, events: Iterable[Dict[str, str]], refresh: str = "PT15M") -> str:
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Offdesk//Binder//EN", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", "X-WR-CALNAME:" + escape(name), "REFRESH-INTERVAL;VALUE=DURATION:" + refresh,
             "X-PUBLISHED-TTL:" + refresh]
    for e in events:
        lines.append("BEGIN:VEVENT")
        lines += ["%s:%s" % (k, v) for k, v in e.items()]
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "".join(p + "\r\n" for line in lines for p in fold(line))
