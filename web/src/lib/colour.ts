import type { BadgeChart, BadgeTone } from '@/components/ui/tone-badge'
import { todayIso } from './format'

/**
 * What colour means in Binder, in one place. Every colour is a ToneBadge tone or a Tenon semantic token:
 * a `tone` (status colour), a `chart` (one categorical colour per stage or type), or the token that paints
 * a mark such as a dot or a card's stripe. The text label always stays beside the colour.
 */
export interface Colour {
  tone?: BadgeTone
  chart?: BadgeChart
  /** A Tenon token for a mark that is only a colour: a dot, a stripe, a status rule. */
  mark: string
}

const chart = (n: BadgeChart): Colour => ({ chart: n, mark: `var(--tenon-chart-${n})` })
const tone = (t: BadgeTone, mark: string): Colour => ({ tone: t, mark })
const NEUTRAL = tone('neutral', 'var(--tenon-text-faint)')

/**
 * The pipeline stages and client statuses. The early and progressing stages are cool to warm categorical
 * colours; won and active are success, lost is error, paused is warning, and parked, dropped and past stay neutral.
 */
export const STAGE: Record<string, Colour> = {
  lead: chart(10),
  contacted: chart(1),
  in_conversation: chart(5),
  proposal_sent: chart(7),
  won: tone('success', 'var(--tenon-text-success)'),
  active: tone('success', 'var(--tenon-text-success)'),
  lost: tone('error', 'var(--tenon-text-error)'),
  paused: tone('warning', 'var(--tenon-text-warning)'),
  parked: NEUTRAL,
  dropped: NEUTRAL,
  past: NEUTRAL,
  identified: chart(2),
  in_talks: chart(4),
  terms_sent: chart(9),
}

/** The card stripe's step, 1 to 8, per stage: neutral, red, orange, yellow, green, then three greys for parked, lost, dropped. */
const STRIPE_STEP: Record<string, number> = {
  lead: 1, contacted: 2, in_conversation: 3, proposal_sent: 4, won: 5, parked: 6, lost: 7, dropped: 8,
  identified: 1, in_talks: 3, terms_sent: 4, active: 5, paused: 6, past: 8,
}

/** The stripe colour for a stage, a `--binder-stripe-N` variable defined in styles.css. An unknown status is step 1. */
export function stripeColour(status: string): string {
  return `var(--binder-stripe-${STRIPE_STEP[status] ?? 1})`
}

/** A stage's colour. A status the map does not know is neutral, as it is on the board. */
export function stageColour(status: string): Colour {
  return STAGE[status] ?? NEUTRAL
}

/** The interaction types, one categorical colour each. A note stays neutral: it is the plain record. */
export const TYPE: Record<string, Colour> = {
  call: chart(6),
  email: chart(3),
  meeting: chart(8),
  message: chart(2),
  note: NEUTRAL,
}

export function typeColour(type: string): Colour {
  return TYPE[type] ?? NEUTRAL
}

/** A contact's relationship: cold is cool, warm is amber, strong is green. */
export const RELATIONSHIP: Record<string, BadgeTone> = {
  cold: 'info',
  warm: 'warning',
  strong: 'success',
}

export function relationshipTone(relationship: string): BadgeTone {
  return RELATIONSHIP[relationship] ?? 'neutral'
}

/** A next step's date: past due is urgent, due within three days is soon, anything later is on track. */
export function dueTone(due: string | null | undefined, now: Date = new Date()): BadgeTone {
  if (!due) return 'neutral'
  if (due < todayIso(now)) return 'urgent'
  if (due <= todayIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3))) return 'soon'
  return 'neutral'
}

/** The attention reasons on Home. A missed next step is urgent; going quiet or stuck, or a key person gone quiet, is a
 * warning. */
export const REASON_TONE: Record<string, BadgeTone> = {
  overdue: 'urgent',
  quiet: 'warning',
  stuck: 'warning',
  quiet_connector: 'warning',
}

/** A Bench column as a ToneBadge: Doing is running, Reviewing is accent, Done is success, and Cancelled is muted. */
export const TASK_TONE: Record<string, BadgeTone> = {
  Doing: 'running',
  Reviewing: 'accent',
  'To do': 'info',
  Backlog: 'neutral',
  Done: 'success',
  Cancelled: 'neutral',
}

export function taskTone(state: string): BadgeTone {
  return TASK_TONE[state] ?? 'neutral'
}
