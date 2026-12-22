-- How a planned step or a logged interaction happens (phone, video, WhatsApp and so on), or null when not said.
-- There is no CHECK on purpose: the repo layer validates it against the type (binder/statuses.py, TYPE_CHANNELS),
-- so a new channel later needs no table rebuild.
ALTER TABLE steps ADD COLUMN channel TEXT;
ALTER TABLE interactions ADD COLUMN channel TEXT;
