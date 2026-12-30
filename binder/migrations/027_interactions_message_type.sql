-- "message" is one of a logged interaction's types, like call, email, meeting and note: the CHECK on
-- interactions.type names it. A CHECK cannot be altered, so the table is rebuilt with the constraint, and a
-- rebuild drops the table's triggers and index, so the three interaction search triggers and interactions_org
-- are written again below. The channel column 024 added goes into the new table too. No row changes.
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
  updated_by     TEXT NOT NULL,
  channel        TEXT
);
INSERT INTO interactions_new (id, org_id, type, happened_at, summary, next_step, next_step_due, author_email,
                              created_at, updated_at, updated_by, channel)
  SELECT id, org_id, type, happened_at, summary, next_step, next_step_due, author_email, created_at, updated_at,
         updated_by, channel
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
