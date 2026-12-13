"""Suggested messages (repo/suggestions.py). Adding one answers 201 with it; Dismiss and Sent answer the message as it
is now, and Sent has logged it in the timeline."""

import sqlite3

from fastapi import APIRouter, Depends, Query

from ..auth import Identity, guard
from ..db import get_db
from ..repo import suggestions
from ..schemas import SuggestionAdd, SuggestionClose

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
