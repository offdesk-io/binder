"""The calendar feeds: read-only .ics files, each at an address nobody can guess (`/feeds/<token>.ics`, the token an
HMAC of the feed's id under BINDER_FEED_SECRET, binder/repo/calfeeds.py). Calendar apps cannot sign in, so the feed
route sits outside the guard and nginx lets exactly this path through. `/api/feeds/links` is behind the guard and
gives the caller their own Actions address and the shared Meetings one."""

import sqlite3

from fastapi import APIRouter, Depends, Request, Response

from ..auth import AGENT_PREFIX, Identity, guard
from ..db import get_db
from ..repo import calfeeds

public = APIRouter()
guarded = APIRouter()
HEADERS = {"Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex"}


def base_url(request: Request) -> str:
    """Where Binder is reached: BINDER_PUBLIC_URL, or without it the request's own scheme and Host."""
    public = request.app.state.settings.public_url
    if public:
        return public
    scheme = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip()
    return "%s://%s" % (scheme if scheme in ("http", "https") else request.url.scheme,
                        request.headers.get("host") or request.url.netloc)


def _not_found() -> Response:
    # Built here, not raised: a 404 for a page is answered with the app's index.html (binder/web.py).
    return Response("Not found", status_code=404, media_type="text/plain")


@public.get("/feeds/{name}.ics")
def feed(name: str, request: Request, db: sqlite3.Connection = Depends(get_db)):
    settings = request.app.state.settings
    feed_id = calfeeds.feed_for_token(db, settings.feed_secret, settings.owners, name)
    if feed_id is None:
        return _not_found()
    if feed_id == calfeeds.MEETINGS_ID:
        body = calfeeds.meetings(db, base_url(request), settings.tz)
    else:
        email = feed_id.split(":", 1)[1]
        body = calfeeds.actions(db, email, dict(settings.owners).get(email, email), base_url(request),
                              settings.tz)
    return Response(body, media_type="text/calendar; charset=utf-8", headers=HEADERS)


@guarded.get("/feeds/links")
def links(request: Request, who: Identity = Depends(guard)):
    settings = request.app.state.settings
    if not settings.feed_secret:
        return {"enabled": False, "actions": None, "meetings": None}
    base = base_url(request)

    def url(feed_id: str) -> str:
        return "%s/feeds/%s.ics" % (base, calfeeds.token(settings.feed_secret, feed_id))
    return {"enabled": True,
            "actions": None if who.email.startswith(AGENT_PREFIX) else url(calfeeds.actions_id(who.email)),
            "meetings": url(calfeeds.MEETINGS_ID)}
