-- A planned step names the people it is with, as a logged interaction does (interaction_contacts). Ticking a step
-- gives them to the interaction it logs. A step's contacts go with the step or the contact.
CREATE TABLE step_contacts (
  step_id    INTEGER NOT NULL REFERENCES steps(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  PRIMARY KEY (step_id, contact_id)
);

CREATE INDEX step_contacts_contact ON step_contacts(contact_id);
