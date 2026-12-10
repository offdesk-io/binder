-- A planned step is no longer a note: it is a call, an email, a meeting or a message. A logged interaction keeps
-- "note". Every existing note step becomes a message, and the default is a message. A CHECK cannot be altered, so
-- steps is rebuilt, which drops its index: steps_org is written again below. steps has no triggers, and step_contacts
-- points at it by name, so it keeps its rows.
CREATE TABLE steps_new (
  id               INTEGER PRIMARY KEY,
  org_id           INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  type             TEXT NOT NULL DEFAULT 'message' CHECK (type IN ('call','email','meeting','message')),
  text             TEXT NOT NULL DEFAULT '',
  due              TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  updated_by       TEXT NOT NULL,
  start_time       TEXT CHECK (start_time IS NULL OR (due IS NOT NULL AND start_time GLOB '[0-2][0-9]:[0-5][0-9]')),
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR (start_time IS NOT NULL AND duration_minutes > 0))
);
INSERT INTO steps_new (id, org_id, type, text, due, created_at, updated_at, updated_by, start_time, duration_minutes)
  SELECT id, org_id, CASE type WHEN 'note' THEN 'message' ELSE type END, text, due, created_at, updated_at,
         updated_by, start_time, duration_minutes
  FROM steps;
DROP TABLE steps;
ALTER TABLE steps_new RENAME TO steps;
CREATE INDEX steps_org ON steps(org_id, due);
