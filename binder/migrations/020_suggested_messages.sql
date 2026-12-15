-- Messages written for a lead, waiting to be read and sent (binder/repo/suggestions.py). A row is `open` until
-- someone dismisses it or marks it sent, which logs it as a `message` interaction. `draft` is 1 until the text has
-- been read, so the page can say "draft, read it before sending". The contact it is for may go: its row is kept,
-- with no contact.
CREATE TABLE suggested_messages (
  id          INTEGER PRIMARY KEY,
  org_id      INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  contact_id  INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  text        TEXT NOT NULL,
  channel     TEXT CHECK (channel IS NULL OR channel IN ('whatsapp','email','linkedin','phone')),
  reason      TEXT,
  draft       INTEGER NOT NULL DEFAULT 1 CHECK (draft IN (0,1)),
  state       TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','sent','dismissed')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT NOT NULL
);
CREATE INDEX suggested_messages_org ON suggested_messages(org_id, state);
