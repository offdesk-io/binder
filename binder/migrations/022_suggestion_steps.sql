-- A suggested message can be written for one planned step (binder/suggest.py): `step_id` names it, so a step gets one
-- draft ever, whether that draft is later sent, dismissed or left open. Ticking or deleting the step clears the link
-- and keeps the message. A second draft for one step is refused by the unique index.
ALTER TABLE suggested_messages ADD COLUMN step_id INTEGER REFERENCES steps(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX suggested_messages_step ON suggested_messages(step_id) WHERE step_id IS NOT NULL;

-- Drafts written before this file know no step. Each record's latest draft is linked to the record's first step when
-- that step is a message or an email that was already due on the day the draft was written, which is what made the
-- runner write it, so the same due step does not get a second draft the first time it runs afterwards.
UPDATE suggested_messages SET step_id = (
  SELECT s.id FROM steps s
  WHERE s.id = (SELECT f.id FROM steps f WHERE f.org_id = suggested_messages.org_id ORDER BY f.due IS NULL, f.due, f.id LIMIT 1)
    AND s.type IN ('message', 'email') AND s.due IS NOT NULL AND s.due <= substr(suggested_messages.created_at, 1, 10))
WHERE id = (SELECT max(m.id) FROM suggested_messages m WHERE m.org_id = suggested_messages.org_id);
