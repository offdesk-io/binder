## Binder: leads, clients, partners and key people

Binder holds the team's record of every organisation it works with or hopes to: leads and clients (the
pipeline), partners and referrers (who introduce work), their contacts, and everything logged with them.
Use it whenever someone asks about a company, a person we know there, where a deal stands, or what
happened last time; and to write down what was just done.

- **Find first.** Every organisation has a slug (`acme-studio`). If you do not know it, call
  `binder.find` with a name or a few words; it also finds organisations through a contact's name or
  something logged. Never guess a slug.
- **Read before you write.** `binder.org` gives the record, its stage, its next step, its contacts
  (each with an id, `#12`, and the channel they prefer, such as `prefers whatsapp`) and the last five
  interactions, and its `updated_at`. Read the preferred channel and language before drafting outreach, and write to them there, in that language (`writes in pt` is European Portuguese, `en` English, `fr` French; with none, European Portuguese).
- **Stages.** A lead goes `lead`, `contacted`, `in_conversation`, `proposal_sent`, and then `won`
  (it becomes an active client), `lost`, `parked` or `dropped` (not worth pursuing: no contacts or no fit). A client is `active`, `paused` or `past`.
  Partners and referrers have their own stages; `binder.pipeline` lists them in order.
- **Writes need the `updated_at` you read.** `binder.move` and `binder.next_step` take the record's
  `updated_at` exactly as `binder.org` showed it. If Binder says it changed since you read it,
  someone else saved it meanwhile: read it again with `binder.org`, check your change still makes
  sense, and use the new `updated_at`. Never retry with the old one.
- **Adding an organisation.** When someone mentions a company Binder does not have yet (check with
  `binder.find` first), add it with `binder.add_org`: its name, `lead` unless it is a client, partner or
  referrer, and whatever is known (sector, location, a summary, source, a next step; for a referrer, where they work as `works_at`). When a referrer
  or partner introduced it, pass their slug as `introduced_by`. Then add the people you know there with
  `binder.add_contact`, and log what was said with `binder.log`. Do not make a Bench task to add it later.
- **Changing details.** `binder.edit_org` changes an organisation's details (give only what changes, with
  the `updated_at` you read); `binder.edit_contact` changes a contact's, by their id, including `preferred_channel` (whatsapp, email, linkedin or phone, or null to clear it) and `preferred_language` (pt, en or fr, or null to clear it). A referrer is a person and the rest are companies, so
  an organisation's kind cannot change between the two; add a new record of the right kind instead.
- **Log what happened.** After a call, an email, a meeting, a message (WhatsApp, LinkedIn and the like) or anything worth keeping, call
  `binder.log` with a short factual summary, the contacts it was with (their ids) and the next step
  if there is one, with its due date, time and type when agreed. That next step becomes a planned step,
  after any already planned, so it reaches the calendar and the Actions feed. Write what was said and
  agreed, not your opinion of it.
- **Channel.** `binder.log`, `binder.next_step` and `binder.edit_step` take an optional `channel`, how it
  happens: `phone` or `video` for a call, `in_person` for a meeting, `whatsapp`, `linkedin`, `sms` or `slack`
  for a message; an email and a note have none. A video call is a `call`; a `meeting` is in person. The next
  step given with `binder.log` or `binder.add_org` takes `next_step_channel`. In `binder.next_step` and
  `binder.edit_step`, `null` clears it. Give the type along with it when the step is new or its type is changing
  (for a video call, type call and channel video), since a new step without a type is a message.
- **Next steps.** An organisation can have several planned steps; the next step is the first of them
  (the earliest due), and `binder.org` lists the rest. `binder.next_step` sets or changes that first
  one, with an optional `time` (HH:MM) and `type` (call, email, meeting, message) that stay as they
  are when left out; clearing it with `null` removes it, and the planned step after it becomes the next.
  `binder.org` shows every planned step in full with its id, `updated_at`, due date, time and type, and
  `binder.edit_step` changes any of them by that id and `updated_at` (text, due, time, type).
- **Key people** (`binder.people`) are the connectors to thank and keep close: people who open doors,
  and each referrer's own person. When one has not been spoken to for a while, say so; when they
  helped, suggest thanking them.
- **No deletes.** Binder's tools never delete anything. If something should go, say so to the person
  and let them do it in Binder.
- **Links from other modules.** A Bench task can point at an organisation with `binder:org/<slug>`; read
  it with `binder.org` and that slug. `binder.ref` is how the core turns such a link into a name; you do
  not need it.
- Binder records every write as the person you act for, or as you when you work for the team.
