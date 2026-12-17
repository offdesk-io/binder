"""Planned steps (repo/steps.py). Adding, changing and deleting one gives back the step; ticking it done logs it in
the timeline and gives back the organisation, whose next step may now be the one after it."""

import sqlite3

from fastapi import APIRouter, Depends, Request, Response

from ..auth import Identity, guard
from ..db import get_db
from ..repo import interactions, steps
from ..schemas import StepCreate, StepDone, StepPatch

router = APIRouter()


@router.post("/orgs/{org_id}/steps", status_code=201)
def add_step(org_id: int, body: StepCreate, db: sqlite3.Connection = Depends(get_db), who: Identity = Depends(guard)):
    return steps.create(db, org_id, body.model_dump(), who.by)


@router.get("/steps/{step_id}")
def get_step(step_id: int, db: sqlite3.Connection = Depends(get_db)):
    return steps.get(db, step_id)


@router.patch("/steps/{step_id}")
def patch_step(step_id: int, body: StepPatch, db: sqlite3.Connection = Depends(get_db),
               who: Identity = Depends(guard)):
    return steps.update(db, step_id, body.model_dump(exclude_unset=True), who.by)


@router.post("/steps/{step_id}/done")
def step_done(step_id: int, body: StepDone, request: Request, db: sqlite3.Connection = Depends(get_db), who: Identity = Depends(guard)):
    return interactions.step_done(db, step_id, body.updated_at, who.by, request.app.state.settings.tz)


@router.delete("/steps/{step_id}", status_code=204)
def delete_step(step_id: int, db: sqlite3.Connection = Depends(get_db), who: Identity = Depends(guard)):
    steps.delete(db, step_id, who.by)
    return Response(status_code=204)
