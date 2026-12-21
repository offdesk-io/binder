import type { BadgeChart, BadgeTone } from '@/components/ui/tone-badge'
import { todayIso } from './format'

/**
 * What colour means in Binder, in one place. Every colour is a ToneBadge `tone` (status colour) or `chart` (one
 * categorical colour per stage or type), plus the variable that paints a mark such as a dot or a card's stripe:
 * `--stage-*` for a stage, a Tenon token for anything else. The text label always stays beside the colour.
 */
export interface Colour {
  tone?: BadgeTone
  chart?: BadgeChart
  /** The variable for a mark that is only a colour: a dot, a stripe, a status rule. */
  mark: string
}

const chart = (n: BadgeChart): Colour => ({ chart: n, mark: `var(--tenon-chart-${n})` })
const tone = (t: BadgeTone, mark = ''): Colour => ({ tone: t, mark })
const NEUTRAL = tone('neutral', 'var(--tenon-text-faint)')

/** A stage's mark is its live `--stage-*` variable from index.css, the colour the board's column line and the card
 * stripes use, so every dot, line and stripe for one stage is the same colour. Its badge keeps a tone or chart. */
const stage = (status: string, badge: Colour): Colour => ({ ...badge, mark: `var(--stage-${status})` })

/**
 * The pipeline stages and client statuses. The early and progressing stages are cool to warm categorical
 * colours; won and active are success, lost is error, paused is warning, and parked, dropped and past stay neutral.
 */
export const STAGE: Record<string, Colour> = Object.fromEntries(Object.entries({
  lead: chart(10),
  contacted: chart(1),
  in_conversation: chart(5),
  proposal_sent: chart(7),
  won: tone('success'),
  active: tone('success'),
  lost: tone('error'),
  paused: tone('warning'),
  parked: NEUTRAL,
  dropped: NEUTRAL,
  past: NEUTRAL,
  identified: chart(2),
  in_talks: chart(4),
  terms_sent: chart(9),
}).map(([s, c]) => [s, stage(s, c)]))

/** The stripe colour for a stage: its `--stage-*` variable. An unknown status takes Lead's. */
export function stripeColour(status: string): string {
  return status in STAGE ? STAGE[status].mark : 'var(--stage-lead)'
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
