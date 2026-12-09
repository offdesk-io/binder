-- "message" joins call, email, meeting and note as an interaction and step type, and a planned step gets an optional
-- start time and length, for a meeting booked ahead. A CHECK cannot be altered, so interactions and steps are
-- rebuilt, which drops their triggers and index: the three interaction search triggers (as 003 left them) and
-- steps_org are written again below.
-- start_time is HH:MM on the step's due day in the team's time zone (BINDER_TZ, Europe/Lisbon), duration_minutes
-- its length in minutes. Both are null on every existing step, and a time is only ever set with a due date: the
-- repo gives a time with no length 60 minutes.
DROP TRIGGER interaction_ai;
DROP TRIGGER interaction_au;
DROP TRIGGER interaction_ad;

CREATE TABLE interactions_new (
  id             INTEGER PRIMARY KEY,
  org_id         INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('call','email','meeting','message','note')),
  happened_at    TEXT NOT NULL,
  summary        TEXT NOT NULL,
  next_step      TEXT,
  next_step_due  TEXT,
  author_email   TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  updated_by     TEXT NOT NULL
);
INSERT INTO interactions_new (id, org_id, type, happened_at, summary, next_step, next_step_due, author_email,
                              created_at, updated_at, updated_by)
  SELECT id, org_id, type, happened_at, summary, next_step, next_step_due, author_email, created_at, updated_at,
         updated_by
  FROM interactions;
DROP TABLE interactions;
ALTER TABLE interactions_new RENAME TO interactions;
CREATE INDEX interactions_org ON interactions(org_id, happened_at);

CREATE TRIGGER interaction_ai AFTER INSERT ON interactions BEGIN
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('interaction', new.id, new.org_id,
    new.type || ' ' || substr(new.happened_at, 1, 10), new.summary || ' ' || coalesce(new.next_step,''));
END;
CREATE TRIGGER interaction_au AFTER UPDATE ON interactions BEGIN
  DELETE FROM search WHERE kind = 'interaction' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('interaction', new.id, new.org_id,
    new.type || ' ' || substr(new.happened_at, 1, 10), new.summary || ' ' || coalesce(new.next_step,''));
END;
CREATE TRIGGER interaction_ad AFTER DELETE ON interactions BEGIN
  DELETE FROM search WHERE kind = 'interaction' AND ref_id = old.id;
END;

CREATE TABLE steps_new (
  id               INTEGER PRIMARY KEY,
  org_id           INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  type             TEXT NOT NULL DEFAULT 'note' CHECK (type IN ('call','email','meeting','message','note')),
  text             TEXT NOT NULL DEFAULT '',
  due              TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  updated_by       TEXT NOT NULL,
  start_time       TEXT CHECK (start_time IS NULL OR (due IS NOT NULL AND start_time GLOB '[0-2][0-9]:[0-5][0-9]')),
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR (start_time IS NOT NULL AND duration_minutes > 0))
);
INSERT INTO steps_new (id, org_id, type, text, due, created_at, updated_at, updated_by)
  SELECT id, org_id, type, text, due, created_at, updated_at, updated_by FROM steps;
DROP TABLE steps;
ALTER TABLE steps_new RENAME TO steps;
CREATE INDEX steps_org ON steps(org_id, due);
