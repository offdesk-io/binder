"""Suggested messages (repo/suggestions.py). Adding one answers 201 with it; Dismiss and Sent answer the message as it
is now, and Sent has logged it in the timeline."""

import logging
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse

from .. import suggest
from ..auth import Identity, guard
from ..db import connect, get_db
from ..repo import suggestions
from ..schemas import SuggestionAdd, SuggestionClose, SuggestionRun

log = logging.getLogger("binder.suggest")
router = APIRouter()


@router.get("/suggestions")
def list_open(limit: int = Query(default=suggestions.LIMIT, ge=1, le=suggestions.LIMIT), db: sqlite3.Connection = Depends(get_db)):
    return suggestions.list_open(db, limit)


@router.get("/orgs/{org_id}/suggestions")
def list_for_org(org_id: int, db: sqlite3.Connection = Depends(get_db)):
    return suggestions.list_for_org(db, org_id)


@router.post("/orgs/{org_id}/suggestions", status_code=201)
def add_suggestion(org_id: int, body: SuggestionAdd, db: sqlite3.Connection = Depends(get_db),
                   who: Identity = Depends(guard)):
    return suggestions.add(db, org_id, body.model_dump(), who.by)


@router.post("/suggestions/{suggestion_id}/dismiss")
def dismiss(suggestion_id: int, body: SuggestionClose, db: sqlite3.Connection = Depends(get_db),
            who: Identity = Depends(guard)):
    return suggestions.dismiss(db, suggestion_id, body.updated_at, who.by)


@router.post("/suggestions/{suggestion_id}/sent")
def sent(suggestion_id: int, body: SuggestionClose, db: sqlite3.Connection = Depends(get_db),
         who: Identity = Depends(guard)):
    return suggestions.mark_sent(db, suggestion_id, body.updated_at, who.by)


@router.post("/suggestions/run", status_code=202)
def run_suggestions(body: SuggestionRun, request: Request, db: sqlite3.Connection = Depends(get_db),
                    who: Identity = Depends(guard)):
    """Writes suggestions for one record, or for every record the runner would pick, in the background. 202 with how many
    records it will write for, 200 when there are none and nothing was called, 503 when there are some and no AI, 409
    while another run is going (the timer's too) or when the record asked for has an open suggestion and no due step still without a draft, 422 for a closed record (lost, parked, dropped or past). The run lock
    is taken before the 202 and the job gives it back."""
    settings = request.app.state.settings
    lock = suggest.RunLock(settings.db_path)
    if not lock.acquire():  # also when the timer's run holds the file lock
        raise HTTPException(409, "Suggestions are already being written")
    handed = False
    try:
        day = suggest.today(settings.tz)
        picks = suggest.pick_one(db, body.org_id, day) if body.org_id is not None else suggest.pick(db, day)
        if not picks:
            suggest.run(db, lambda: None, picks, day, who.by, body.org_id)  # records the empty run; touches no AI
            return JSONResponse({"picked": 0}, status_code=200)
        ai = request.app.state.ai
        if ai is None:
            raise HTTPException(503, "AI is not set up on this server")
        db_path = settings.db_path

        def job() -> None:
            # Runs on its own thread and gives the lock back, whatever happens.
            try:
                conn = connect(db_path)
                try:
                    suggest.run(conn, lambda: ai, picks, day, who.by, body.org_id)
                finally:
                    conn.close()
            except Exception:
                log.exception("suggestion run failed")
            finally:
                lock.release()

        request.app.state.run_job(job)
        handed = True
        return {"picked": len(picks)}
    finally:
        if not handed:
            lock.release()
