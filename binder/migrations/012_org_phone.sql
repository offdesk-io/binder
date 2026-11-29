-- An organisation's own phone number, for every kind. A referrer's phone stays on its primary contact (`person`),
-- where the drawer keeps reading it. ALTER keeps the table, so existing rows get null; the search triggers are
-- recreated so a phone number is found like a website or location, and the org rows are indexed again.
ALTER TABLE organisations ADD COLUMN phone TEXT;

DROP TRIGGER org_ai;
DROP TRIGGER org_au;

CREATE TRIGGER org_ai AFTER INSERT ON organisations BEGIN
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.description,'') || ' ' || coalesce(new.sector,'') || ' ' ||
    new.tags || ' ' || coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
CREATE TRIGGER org_au AFTER UPDATE ON organisations BEGIN
  DELETE FROM search WHERE kind = 'org' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.description,'') || ' ' || coalesce(new.sector,'') || ' ' ||
    new.tags || ' ' || coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;

DELETE FROM search WHERE kind = 'org';
INSERT INTO search(kind, ref_id, org_id, title, body)
  SELECT 'org', id, id, name,
    coalesce(summary,'') || ' ' || coalesce(description,'') || ' ' || coalesce(sector,'') || ' ' ||
    tags || ' ' || coalesce(next_step,'') || ' ' || coalesce(website,'') || ' ' || coalesce(location,'') || ' ' ||
    coalesce(phone,'')
  FROM organisations;
