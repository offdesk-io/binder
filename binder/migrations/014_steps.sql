-- Planned steps: what is to be done next for a record, several written ahead
-- (binder/repo/steps.py). A step is open until it is ticked, which logs it as an
-- interaction and deletes it. The organisation's next_step and next_step_due
-- stay, as a copy of the first open step (dated before undated, earliest due
-- first, then oldest), kept up to date by steps.sync() in every write.
-- text is '' only for a step that has a due date and no words, as next_step
-- could be before this migration.
CREATE TABLE steps (
  id          INTEGER PRIMARY KEY,
  org_id      INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  type        TEXT NOT NULL DEFAULT 'note' CHECK (type IN ('call','email','meeting','note')),
  text        TEXT NOT NULL DEFAULT '',
  due         TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT NOT NULL
);
CREATE INDEX steps_org ON steps(org_id, due);

-- Every record's current next step becomes its one planned step, as a note.
INSERT INTO steps(org_id, type, text, due, created_at, updated_at, updated_by)
  SELECT id, 'note', coalesce(next_step, ''), next_step_due, updated_at, updated_at, updated_by
  FROM organisations
  WHERE trim(coalesce(next_step, '')) <> '' OR next_step_due IS NOT NULL
  ORDER BY id;
