import datetime
import sqlite3
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request

from .. import statuses
from ..auth import Identity, guard
from ..db import get_db
from ..repo import feeds, search

router = APIRouter()


@router.get("/whoami")
def whoami(who: Identity = Depends(guard)):
    return {"email": who.email, "name": who.name, "teams": list(who.teams)}


@router.get("/meta")
def meta(request: Request):
    return {
        "kinds": list(statuses.KINDS),
        "lead_statuses": list(statuses.LEAD_STATUSES),
        "open_lead_statuses": list(statuses.OPEN_LEAD_STATUSES),
        "client_statuses": list(statuses.CLIENT_STATUSES),
        "partner_statuses": list(statuses.PARTNER_STATUSES),
        "referrer_statuses": list(statuses.REFERRER_STATUSES),
        "interaction_types": list(statuses.INTERACTION_TYPES),
        "step_types": list(statuses.STEP_TYPES),
        "step_channels": {t: list(c) for t, c in statuses.TYPE_CHANNELS.items()},
        "relationships": list(statuses.RELATIONSHIPS),
        "channels": list(statuses.CHANNELS),
        "languages": list(statuses.LANGUAGES),
        "sectors": list(statuses.SECTORS),
        "owners": [{"email": e, "name": n} for e, n in request.app.state.settings.owners],
        "ai": request.app.state.ai is not None,
        "bench": request.app.state.bench is not None,
    }


@router.get("/search")
def search_all(q: str = "", db: sqlite3.Connection = Depends(get_db)):
    return search.query(db, q[:200])


@router.get("/attention")
def needs_attention(request: Request, db: sqlite3.Connection = Depends(get_db)):
    return feeds.attention(db, tz=request.app.state.settings.tz)


@router.get("/activity")
def recent_activity(limit: int = 30, db: sqlite3.Connection = Depends(get_db)):
    return feeds.activity(db, limit=min(max(limit, 1), 200))


@router.get("/trends")
def trends(request: Request, since: Optional[datetime.date] = None, by: Literal["day", "week"] = "day",
           db: sqlite3.Connection = Depends(get_db)):
    return feeds.trends(db, since=since.isoformat() if since else None, by=by, tz=request.app.state.settings.tz)


@router.get("/calendar")
def calendar(request: Request, since: datetime.date = Query(alias="from"), until: datetime.date = Query(alias="to"),
             db: sqlite3.Connection = Depends(get_db)):
    return feeds.calendar(db, since.isoformat(), until.isoformat(), tz=request.app.state.settings.tz)


@router.get("/steps/upcoming")
def upcoming_steps(request: Request, limit: int = 10, db: sqlite3.Connection = Depends(get_db)):
    return feeds.upcoming_steps(db, limit=min(max(limit, 1), 50), tz=request.app.state.settings.tz)
