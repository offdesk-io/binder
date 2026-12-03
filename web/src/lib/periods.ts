import type { TrendBy } from '../api/types'
import { todayIso } from './format'
import { readChoice, writeChoice } from './remembered'

/* The charts' one period picker, as on Bench's reports. `short` is what the button shows and `label` its title.
 * "This week" is the calendar week, Monday to today; the others count back from today. All has no start. */
export const REPORT_WINDOWS = [
  { id: 'week', label: 'This week', short: 'Week', days: 0 },
  { id: '7', label: 'Past 7 days', short: '7d', days: 7 },
  { id: '15', label: 'Past 15 days', short: '15d', days: 15 },
  { id: '30', label: 'Past 30 days', short: '30d', days: 30 },
  { id: '60', label: 'Past 60 days', short: '60d', days: 60 },
  { id: '90', label: 'Past 90 days', short: '90d', days: 90 },
  { id: 'all', label: 'All', short: 'All', days: 0 },
] as const

export type ReportWindow = (typeof REPORT_WINDOWS)[number]['id']

const KEY = 'binder-report-window'
const IDS: readonly ReportWindow[] = REPORT_WINDOWS.map((w) => w.id)

export const readReportWindow = (): ReportWindow => readChoice(KEY, IDS, '30')
export const writeReportWindow = (id: ReportWindow) => writeChoice(KEY, id)

/** The first day of the window as YYYY-MM-DD, or undefined for All. */
export function reportWindowStart(id: ReportWindow, now: Date = new Date()): string | undefined {
  if (id === 'all') return undefined
  const back = id === 'week' ? (now.getDay() + 6) % 7 : REPORT_WINDOWS.find((w) => w.id === id)!.days // Monday = 0
  return todayIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back))
}

/** By day for the short windows, by week for the rest. */
export const reportWindowBucket = (id: ReportWindow): TrendBy =>
  id === 'week' || id === '7' || id === '15' ? 'day' : 'week'
