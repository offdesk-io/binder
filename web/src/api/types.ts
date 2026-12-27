/* Response and request shapes. The README's API section is the reference:
 * change the two together. */

/** Leads and clients are the pipeline. Partners and referrers introduce them, never appear in the pipeline or
 * activity, and need attention only for an overdue next step. A referrer is a person, kept as an organisation
 * named after them. */
export type Kind = 'lead' | 'client' | 'partner' | 'referrer'
export type PipelineKind = 'lead' | 'client'
export type IntroducerKind = 'partner' | 'referrer'

/** The partner or referrer who introduced a lead or client. */
export interface Introducer {
  id: number
  slug: string
  name: string
  kind: IntroducerKind
}

/** A lead or client a partner or referrer introduced. */
export interface Introduced {
  id: number
  slug: string
  name: string
  kind: PipelineKind
  status: string
}

export interface Org {
  id: number
  slug: string
  name: string
  kind: Kind
  status: string
  website: string | null
  sector: string | null
  size: string | null
  location: string | null
  /** The organisation's own number, on every kind. A referrer's own phone is `person.phone`. */
  phone: string | null
  owner_email: string | null
  source: string | null
  value_estimate: number | null
  tags: string[]
  summary: string | null
  /** The first planned step's text and due date (`steps[0]`), kept in step by the API. Writing them changes that
   * step, makes one when there is none, and clearing both deletes it. */
  next_step: string | null
  next_step_due: string | null
  /** Every planned step still to do, the next one first: dated before undated, earliest due, then oldest. */
  steps: Step[]
  /** Set only on a lead or client. `introduced_by` is the same record, named. */
  introduced_by_id: number | null
  introduced_by: Introducer | null
  /** Sorted by name. Always empty on a lead or client. */
  introduced: Introduced[]
  /** When the record was last moved to `won`, or null if it never was. */
  won_at: string | null
  /** A referrer's only: where the person works, as free text. Null on every other kind. */
  works_at: string | null
  /** A referrer's own details, kept on its primary contact. Null for every other kind. */
  person: Person | null
  last_contact: string | null
  created_at: string
  updated_at: string
  updated_by: string
}

/** A planned step. Ticking it logs it in the timeline as an interaction of its type, "<text>", and deletes
 * it. `text` is '' only for a step made from a due date alone. */
export interface Step {
  id: number
  org_id: number
  type: string
  /** How it happens: one of meta's `step_channels` for the type, or null. */
  channel: string | null
  text: string
  due: string | null
  /** `HH:MM` on the due day in the team's time zone, or null. Only with a due date. */
  start_time: string | null
  /** The length in minutes; 30 when a time is set without one, null without a time. */
  duration_minutes: number | null
  /** People of the organisation the step is with, sorted. */
  contact_ids: number[]
  created_at: string
  updated_at: string
  updated_by: string
}

/** A message written for a record, waiting to be read and sent. Nothing sends it: Mark sent logs it in the timeline as a
 * `message`, Dismiss takes it off the lists. Both rows stay. */
export interface Suggestion {
  id: number
  org_id: number
  org_name: string
  org_slug: string
  contact_id: number | null
  contact_name: string | null
  /** The planned step it was written for, or null for a message about the record, or once the step is ticked or deleted. */
  step_id: number | null
  text: string
  channel: string | null
  /** A line on why it is suggested now. */
  reason: string | null
  /** True until the text is read: the card says to read it before sending. */
  draft: boolean
  state: 'open' | 'sent' | 'dismissed'
  created_at: string
  updated_at: string
  updated_by: string
}

/** Dismisses or marks sent a suggested message, against its own updated_at. */
export interface SuggestionClose {
  updated_at: string
}

export interface PersonFields {
  email: string | null
  phone: string | null
  linkedin_url: string | null
}

export interface Person extends PersonFields {
  contact_id: number
}

export interface Owner {
  email: string
  name: string
}

export interface Contact {
  id: number
  org_id: number
  org_name: string
  org_slug: string
  name: string
  role: string | null
  email: string | null
  phone: string | null
  linkedin_url: string | null
  notes: string | null
  is_primary: boolean
  relationship: string | null
  /** How they want to be reached: one of meta's `channels`, or null. */
  preferred_channel: string | null
  /** The language to write to them in: one of meta's `languages`, or null. */
  preferred_language: string | null
  /** Starred as a key connector. A referrer's own person is a key person without it. */
  connector: boolean
  postal_address: string | null
  /** Read only: this is a referrer's own person, so a key person whatever `connector` says. */
  is_referrer: boolean
  created_at: string
  updated_at: string
  updated_by: string
}

/** The referrer a key person is, when they are one. */
export interface PersonReferrer {
  id: number
  slug: string
  name: string
  status: string
}

/** A key person: a contact starred as a key connector, or a referrer's own person. */
export interface KeyPerson {
  id: number
  org_id: number
  name: string
  role: string | null
  email: string | null
  phone: string | null
  linkedin_url: string | null
  connector: boolean
  postal_address: string | null
  org_name: string
  org_slug: string
  /** Set for a referrer's own person, else null. */
  referrer: PersonReferrer | null
  /** Their newest log, or null when there is none. */
  last_contact: string | null
  /** The leads and clients their referrer introduced; 0 for everyone else. */
  introduced_count: number
}

/** One key person's year-end thanks for one year. */
export interface Thanks {
  id: number
  contact_id: number
  year: number
  what: string | null
  /** The day it was sent, or null while it has not been. */
  sent_on: string | null
  note: string | null
  created_at: string
  updated_at: string
  updated_by: string
}

/** A line of a year's thanks checklist: the person, and their row for that year or null. */
export interface ThanksItem {
  person: KeyPerson
  thanks: Thanks | null
}

export interface Interaction {
  id: number
  org_id: number
  type: string
  /** How it happens: one of meta's `step_channels` for the type, or null. */
  channel: string | null
  happened_at: string
  summary: string
  next_step: string | null
  next_step_due: string | null
  contact_ids: number[]
  author_email: string
  created_at: string
  updated_at: string
  updated_by: string
}

export interface StatusChange {
  id: number
  org_id: number
  from_status: string | null
  to_status: string
  at: string
  by_email: string
}

export type TimelineInteraction = Omit<Interaction, 'author_email'> & { kind: 'interaction'; at: string; by_email: string }
export type TimelineStatus = StatusChange & { kind: 'status' }
/** A finished Bench task. `at` is midnight UTC on the day it was done. */
export interface TimelineBench { kind: 'bench'; id: string; title: string; at: string; by_email: string | null; url: string }
export type TimelineItem = TimelineInteraction | TimelineStatus | TimelineBench

/** A Bench task linked to an organisation through `[lead:: <slug>]`. `done` is finished work only; a cancelled
 * task has `cancelled` set, state "Cancelled", and `done_on` holds the day it was cancelled. */
export interface BenchTask {
  task_key: string
  board: string
  title: string
  state: string
  done: boolean
  cancelled: boolean
  done_on: string | null
  due: string | null
  assignee: string | null
  fetched_at: string
  url: string
}

/** The Work section's answer. `fetched_at` is null until the first read finishes. `refreshing` is true while a
 * refresh is running, and the page asks again until it is false. */
export interface Work {
  tasks: BenchTask[]
  fetched_at: string | null
  error: string | null
  refreshing: boolean
}

export interface ActivityItem {
  kind: 'interaction' | 'status'
  id: number
  org_id: number
  org_name: string
  org_slug: string
  at: string
  type: string | null
  /** How it happens: one of meta's `step_channels` for the type, or null. */
  channel: string | null
  summary: string | null
  from_status: string | null
  to_status: string | null
  by_email: string
}

/** The organisation an item on the calendar belongs to. */
export interface CalendarOrg {
  org_id: number
  org_name: string
  org_slug: string
  owner_email: string | null
}

/** A planned step on its due day (`id` is the step's, `at` null), or an interaction on the day it happened. `date` is
 * a day in BINDER_TZ. */
export interface CalendarItem extends CalendarOrg {
  kind: 'next_step' | 'interaction'
  id: number
  date: string
  /** The step's words (empty for a step made from a date alone), or the interaction's summary. */
  text: string | null
  /** What the calendar calls it: "<Verb> <person>" in English, such as "Call Ana Example". The person is the step's
   * first contact, else the organisation's primary contact, else the organisation's name. */
  title: string
  type: string | null
  /** How it happens: one of meta's `step_channels` for the type, or null. */
  channel: string | null
  at: string | null
  /** A step's `HH:MM` and length, null without one and on an interaction. */
  start_time: string | null
  duration_minutes: number | null
  /** The people a step is with. Not sent on an interaction. */
  contact_ids?: number[]
  /** The `updated_at` a change sends back: the step's own on a next step (marking it done, a new due date), the
   * interaction's own on an interaction (a new date). */
  updated_at: string
  /** True for a next step due before today, unless its record is in the lead backlog, lost, parked or dropped. */
  overdue: boolean
}

export interface UndatedStep extends CalendarOrg {
  /** The step's id. */
  id: number
  type: string
  /** How it happens: one of meta's `step_channels` for the type, or null. */
  channel: string | null
  text: string
  /** As on a calendar item. */
  title: string
  contact_ids: number[]
  updated_at: string
}

export interface CalendarFeed {
  /** The date now in BINDER_TZ. */
  today: string
  items: CalendarItem[]
  /** Every step with no due date, by organisation A to Z, whatever the range. */
  undated: UndatedStep[]
}

/** The calendar feed addresses for the signed-in person. `actions` is theirs alone; `enabled` is false when the
 * server has no feed secret. */
export interface FeedLinks {
  enabled: boolean
  actions: string | null
  meetings: string | null
}

/** An open planned step with its organisation, for the Overview's Next steps. */
export interface UpcomingStep {
  id: number
  type: string
  /** How it happens: one of meta's `step_channels` for the type, or null. */
  channel: string | null
  text: string
  due: string | null
  start_time: string | null
  duration_minutes: number | null
  /** What ticking the step done sends back, as on any step. */
  updated_at: string
  org_id: number
  org_name: string
  org_slug: string
  /** True for a step due before today. Steps on a backlog, lost, parked or dropped record are not listed. */
  overdue: boolean
}

export type TrendBy = 'day' | 'week'

/** Counts over time. `buckets` holds the first day of each, oldest first; every series has one number per bucket. */
export interface Trends {
  by: TrendBy
  buckets: string[]
  leads: { won: number[]; forward: number[] }
  introducers: { partner: number[]; referrer: number[] }
  /** `total`, then one series per interaction type. */
  interactions: Record<string, number[]>
}

export interface SearchHit {
  kind: 'org' | 'contact' | 'interaction' | 'research'
  id: number
  org_id: number
  org_name: string
  org_slug: string
  /** The organisation's current status, which sets the stage colour the hit shows. */
  org_status: string
  org_kind: Kind
  title: string
  snippet: string
  /** The person a research brief is about; null for every other hit. */
  contact_id: number | null
  /** A contact hit for a key person, who shows the star. False for every other hit. */
  key_person: boolean
}

export type Reason = 'overdue' | 'quiet' | 'stuck'

export type PersonReason = 'quiet_connector'

export interface OrgAttention {
  org: Org
  reasons: Reason[]
}

/** A key person with no log in 90 days. These come after the organisations. */
export interface PersonAttention {
  contact: KeyPerson
  reasons: PersonReason[]
}

export type AttentionItem = OrgAttention | PersonAttention

export interface Meta {
  kinds: Kind[]
  lead_statuses: string[]
  open_lead_statuses: string[]
  client_statuses: string[]
  partner_statuses: string[]
  referrer_statuses: string[]
  /** What a logged interaction can be. */
  interaction_types: string[]
  /** What a planned step can be: the interaction types without `note`. */
  step_types: string[]
  /** The channels each type takes; an empty list for email and note. */
  step_channels: Record<string, string[]>
  relationships: string[]
  /** How a contact can prefer to be reached. */
  channels: string[]
  /** The languages a contact can be written to in: `pt`, `en`, `fr`. */
  languages: string[]
  /** The sector keys; an organisation's `sector` is one of these or null. */
  sectors: string[]
  /** Who a record can be handled by. Empty when the server has none set: then only nobody. */
  owners: Owner[]
  /** False when the server has no AI: research and summarise are hidden. */
  ai: boolean
  /** False when Bench is not connected: the Work section is hidden. */
  bench: boolean
}

export interface Who {
  email: string
  name: string
  teams: string[]
}

/* Request bodies. A PATCH carries the updated_at it loaded and only the
 * fields that changed. */

/** Marks the next step (the first planned step) done, against the organisation's updated_at: it is logged and
 * deleted, and the step after it becomes the next step. */
export interface NextStepDone {
  updated_at: string
}

/** A new planned step; its type is a message when left out. */
export interface StepInput {
  type?: string
  /** One of meta's `step_channels` for the type; null clears it. */
  channel?: string | null
  text: string
  due?: string | null
  start_time?: string | null
  duration_minutes?: number | null
  contact_ids?: number[]
}

export interface StepPatch {
  updated_at: string
  type?: string
  /** One of meta's `step_channels` for the type; null clears it. */
  channel?: string | null
  text?: string
  due?: string | null
  start_time?: string | null
  duration_minutes?: number | null
  contact_ids?: number[]
}

/** Ticks a planned step, against its own updated_at. */
export interface StepDone {
  updated_at: string
}

export interface OrgFields {
  name: string
  website: string | null
  sector: string | null
  size: string | null
  location: string | null
  /** The organisation's own number, on every kind. A referrer's own phone is `person.phone`. Optional until the form sends it. */
  phone?: string | null
  owner_email: string | null
  source: string | null
  value_estimate: number | null
  tags: string[]
  summary: string | null
  next_step: string | null
  next_step_due: string | null
}
/** `introduced_by_id` is a partner's or referrer's id, and only a lead or client takes one. */
/** Only a referrer takes `person` and `works_at`, and a referrer refuses `website`, `size`, `sector` and a value. */
/** `status` starts the record at one of its kind's statuses; left out it starts at the first (422 on any other, and
 * on `won` for a lead). */
export type OrgInput = Pick<OrgFields, 'name'> & Partial<OrgFields> & {
  kind?: Kind
  status?: string
  introduced_by_id?: number | null
  works_at?: string | null
  person?: Partial<PersonFields>
}
/** A `kind` that differs from the record's refiles it: it takes the new kind's first status, or `status` if the
 * same PATCH sends one for the new kind. Becoming a partner clears `introduced_by_id`. Lead, client and partner move
 * among themselves; a change into or out of referrer is refused (422). */
export type OrgPatch = Partial<OrgFields> & {
  kind?: Kind
  status?: string
  introduced_by_id?: number | null
  works_at?: string | null
  /** Only the person fields that changed. Renaming a referrer renames its primary contact too. */
  person?: Partial<PersonFields>
  updated_at: string
}

/** A card put down on the board. `status` is always sent, and `updated_at` is checked only when it changes. `before` is the
 * id of the card just under it and `after` of the one just above. */
export interface OrgMove {
  updated_at: string
  status: string
  before: number | null
  after: number | null
}

export interface ContactFields {
  name: string
  role: string | null
  email: string | null
  phone: string | null
  linkedin_url: string | null
  notes: string | null
  is_primary: boolean
  relationship: string | null
  /** How they want to be reached: one of meta's `channels`, or null. */
  preferred_channel: string | null
  /** The language to write to them in: one of meta's `languages`, or null. */
  preferred_language: string | null
  connector: boolean
  postal_address: string | null
}
export type ContactInput = Pick<ContactFields, 'name'> & Partial<ContactFields>
export type ContactPatch = Partial<ContactFields> & { updated_at: string }

/** `updated_at` is the row's as loaded, or null when there was no row yet. Only the fields that changed. */
export interface ThanksPut {
  updated_at: string | null
  what?: string | null
  sent_on?: string | null
  note?: string | null
}

export interface InteractionFields {
  type: string
  /** How it happens: one of meta's `step_channels` for the type, or null. */
  channel: string | null
  summary: string
  happened_at: string
  next_step: string | null
  next_step_due: string | null
  contact_ids: number[]
}
export type InteractionInput = Pick<InteractionFields, 'type' | 'summary'> & Partial<InteractionFields>
export type InteractionPatch = Partial<InteractionFields> & { updated_at: string }

export interface BriefPerson {
  name: string
  role: string
  /** Null for someone not yet in Binder. */
  contact_id: number | null
  why: string
}

export interface BriefNews {
  headline: string
  date: string
  url: string
}

export interface Brief {
  overview: string
  what_they_do: string
  size_and_funding: string
  people: BriefPerson[]
  recent_news: BriefNews[]
  likely_needs: string[]
  offdesk_angle: string
  open_questions: string[]
}

export interface Source {
  url: string
  title: string
}

export interface Research {
  id: number
  org_id: number
  contact_id: number | null
  status: 'running' | 'done' | 'failed'
  brief: Brief | null
  sources: Source[]
  model: string | null
  input_tokens: number | null
  output_tokens: number | null
  web_searches: number | null
  cost_usd: number | null
  error: string | null
  run_at: string
  finished_at: string | null
  author_email: string
}

/** A log entry's fields, from pasted text. Nothing is saved. */
export interface Summary {
  summary: string
  type: string
  happened_at: string | null
  next_step: string | null
  next_step_due: string | null
  contact_ids: number[]
}
