-- The language a contact is written to in: Portuguese, English or French. Null means nobody has said.
-- ALTER ... ADD COLUMN keeps the contacts table as it is, so its search triggers stay.
ALTER TABLE contacts ADD COLUMN preferred_language TEXT
  CHECK (preferred_language IS NULL OR preferred_language IN ('pt','en','fr'));
