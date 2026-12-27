-- Where a record's card sits in its column on the board, which people now order by hand: lowest first, among the
-- records of the same kind and status. A client's is never read, since the Won column runs by date.
-- The first order is the one each column showed until now: next step's due date, then the undated, each by name as
-- a browser compares them (board_name_key, in binder/db.py), then last changed first.

-- The search trigger ran on every update. It now runs only when something it indexes is written, so neither this
-- migration nor a move on the board rewrites the index.
DROP TRIGGER org_au;

ALTER TABLE organisations ADD COLUMN board_position INTEGER NOT NULL DEFAULT 0;

WITH placed AS (
  SELECT id, row_number() OVER (
    PARTITION BY kind, status
    ORDER BY nullif(next_step_due, '') IS NULL, nullif(next_step_due, ''), board_name_key(name), updated_at DESC, id) AS place
  FROM organisations
)
UPDATE organisations SET board_position = (SELECT place FROM placed WHERE placed.id = organisations.id);

CREATE TRIGGER org_au AFTER UPDATE OF name, summary, works_at, sector, tags, next_step, website, location, phone
ON organisations BEGIN
  DELETE FROM search WHERE kind = 'org' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.works_at,'') || ' ' || coalesce(new.sector,'') || ' ' ||
    new.tags || ' ' || coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
