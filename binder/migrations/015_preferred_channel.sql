-- How a contact wants to be reached: the one channel they answer. Null means nobody has said.
-- ALTER ... ADD COLUMN keeps the contacts table as it is, so its search triggers stay.
ALTER TABLE contacts ADD COLUMN preferred_channel TEXT
  CHECK (preferred_channel IS NULL OR preferred_channel IN ('whatsapp','email','linkedin','phone'));
