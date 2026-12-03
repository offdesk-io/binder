-- One text about a record, `summary`, where there were two, and `works_at` for a referrer, the free text that says
-- where the person works. For a lead, client or partner, `description` merges into `summary`: whichever one is
-- filled is kept, two different texts become description, a blank line, then the old summary, and two equal ones
-- stay one. A referrer's description was where they work, so it moves to `works_at` and its summary is left as it
-- is. Dropping a column means rebuilding the table, which drops its search triggers and CHECKs, so the kind CHECK
-- is written again below, the triggers are recreated without description and with works_at, and the org rows are
-- indexed again.
DROP TRIGGER org_ai;
DROP TRIGGER org_au;
DROP TRIGGER org_ad;

CREATE TABLE organisations_new (
  id                INTEGER PRIMARY KEY,
  slug              TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  website           TEXT,
  sector            TEXT,
  size              TEXT,
  location          TEXT,
  kind              TEXT NOT NULL CHECK (kind IN ('lead','client','partner','referrer')),
  status            TEXT NOT NULL,
  owner_email       TEXT,
  source            TEXT,
  value_estimate    REAL,
  tags              TEXT NOT NULL DEFAULT '[]',
  summary           TEXT,
  next_step         TEXT,
  next_step_due     TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  updated_by        TEXT NOT NULL,
  -- Set only on a lead or client, and only to a partner or referrer: the repo checks both.
  introduced_by_id  INTEGER REFERENCES organisations(id) ON DELETE SET NULL,
  person_contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  phone             TEXT,
  -- Set only on a referrer: the repo checks it.
  works_at          TEXT
);

INSERT INTO organisations_new (id, slug, name, website, sector, size, location, kind, status, owner_email, source,
                               value_estimate, tags, summary, next_step, next_step_due, created_at, updated_at,
                               updated_by, introduced_by_id, person_contact_id, phone, works_at)
  SELECT id, slug, name, website, sector, size, location, kind, status, owner_email, source, value_estimate, tags,
         CASE
           WHEN kind = 'referrer' OR trim(coalesce(description, '')) = '' THEN summary
           WHEN trim(coalesce(summary, '')) = '' THEN description
           WHEN trim(description) = trim(summary) THEN summary
           ELSE description || char(10) || char(10) || summary
         END,
         next_step, next_step_due, created_at, updated_at, updated_by, introduced_by_id, person_contact_id, phone,
         CASE WHEN kind = 'referrer' AND trim(coalesce(description, '')) <> '' THEN description END
  FROM organisations;

DROP TABLE organisations;
ALTER TABLE organisations_new RENAME TO organisations;

CREATE INDEX organisations_introduced_by ON organisations(introduced_by_id);

CREATE TRIGGER org_ai AFTER INSERT ON organisations BEGIN
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.works_at,'') || ' ' || coalesce(new.sector,'') || ' ' ||
    new.tags || ' ' || coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
CREATE TRIGGER org_au AFTER UPDATE ON organisations BEGIN
  DELETE FROM search WHERE kind = 'org' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.works_at,'') || ' ' || coalesce(new.sector,'') || ' ' ||
    new.tags || ' ' || coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
CREATE TRIGGER org_ad AFTER DELETE ON organisations BEGIN
  DELETE FROM search WHERE org_id = old.id;
END;

DELETE FROM search WHERE kind = 'org';
INSERT INTO search(kind, ref_id, org_id, title, body)
  SELECT 'org', id, id, name,
    coalesce(summary,'') || ' ' || coalesce(works_at,'') || ' ' || coalesce(sector,'') || ' ' ||
    tags || ' ' || coalesce(next_step,'') || ' ' || coalesce(website,'') || ' ' || coalesce(location,'') || ' ' ||
    coalesce(phone,'')
  FROM organisations;
