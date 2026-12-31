-- Search results print the search body as their snippet, so the body holds what people read: an
-- organisation's tags as plain words, not the stored JSON (`["web", "audit"]`), and its sector as the label
-- the screens show (`Retail and e-commerce`, from SECTOR_LABEL in web/src/lib/sectors.ts), not the stored
-- key (`retail_ecommerce`). A sector the list does not know (an older free-text one) stays as it is.
-- Searching the label's words finds the record; the key alone does not have to match. The org_* triggers
-- are recreated with the new body (org_au keeps its UPDATE OF list, so a move on the board does not rewrite
-- the index) and the org rows are indexed again.
DROP TRIGGER org_ai;
DROP TRIGGER org_au;
DROP TRIGGER org_ad;

CREATE TRIGGER org_ai AFTER INSERT ON organisations BEGIN
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.works_at,'') || ' ' ||
    CASE new.sector
      WHEN 'manufacturing' THEN 'Manufacturing'
      WHEN 'consulting' THEN 'Consulting'
      WHEN 'technology' THEN 'Technology'
      WHEN 'retail_ecommerce' THEN 'Retail and e-commerce'
      WHEN 'healthcare' THEN 'Healthcare'
      WHEN 'construction_installations' THEN 'Construction and installations'
      WHEN 'finance' THEN 'Finance'
      ELSE coalesce(new.sector, '')
    END || ' ' ||
    CASE WHEN json_valid(new.tags)
         THEN coalesce((SELECT group_concat(value, ' ') FROM json_each(new.tags)), '')
         ELSE new.tags END || ' ' ||
    coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
CREATE TRIGGER org_au AFTER UPDATE OF name, summary, works_at, sector, tags, next_step, website, location, phone
ON organisations BEGIN
  DELETE FROM search WHERE kind = 'org' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, org_id, title, body) VALUES ('org', new.id, new.id, new.name,
    coalesce(new.summary,'') || ' ' || coalesce(new.works_at,'') || ' ' ||
    CASE new.sector
      WHEN 'manufacturing' THEN 'Manufacturing'
      WHEN 'consulting' THEN 'Consulting'
      WHEN 'technology' THEN 'Technology'
      WHEN 'retail_ecommerce' THEN 'Retail and e-commerce'
      WHEN 'healthcare' THEN 'Healthcare'
      WHEN 'construction_installations' THEN 'Construction and installations'
      WHEN 'finance' THEN 'Finance'
      ELSE coalesce(new.sector, '')
    END || ' ' ||
    CASE WHEN json_valid(new.tags)
         THEN coalesce((SELECT group_concat(value, ' ') FROM json_each(new.tags)), '')
         ELSE new.tags END || ' ' ||
    coalesce(new.next_step,'') || ' ' || coalesce(new.website,'') || ' ' ||
    coalesce(new.location,'') || ' ' || coalesce(new.phone,''));
END;
CREATE TRIGGER org_ad AFTER DELETE ON organisations BEGIN
  DELETE FROM search WHERE org_id = old.id;
END;

DELETE FROM search WHERE kind = 'org';
INSERT INTO search(kind, ref_id, org_id, title, body)
  SELECT 'org', id, id, name,
    coalesce(summary,'') || ' ' || coalesce(works_at,'') || ' ' ||
    CASE sector
      WHEN 'manufacturing' THEN 'Manufacturing'
      WHEN 'consulting' THEN 'Consulting'
      WHEN 'technology' THEN 'Technology'
      WHEN 'retail_ecommerce' THEN 'Retail and e-commerce'
      WHEN 'healthcare' THEN 'Healthcare'
      WHEN 'construction_installations' THEN 'Construction and installations'
      WHEN 'finance' THEN 'Finance'
      ELSE coalesce(sector, '')
    END || ' ' ||
    CASE WHEN json_valid(tags)
         THEN coalesce((SELECT group_concat(value, ' ') FROM json_each(tags)), '')
         ELSE tags END || ' ' ||
    coalesce(next_step,'') || ' ' || coalesce(website,'') || ' ' ||
    coalesce(location,'') || ' ' || coalesce(phone,'')
  FROM organisations;
