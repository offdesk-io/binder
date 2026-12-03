/* Months as `YYYY-MM` and days as `YYYY-MM-DD`, worked out in UTC so no time zone moves them. */

export function monthOf(day: string): string {
  return day.slice(0, 7)
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)
}

/** The first and last day of a month. */
export function monthDays(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number)
  return [`${month}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** `December 2026`. */
export function monthName(month: string): string {
  return MONTH.format(new Date(`${month}-01T00:00:00Z`))
}

/** `Thu 3 Dec`. */
export function dayName(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`)).replace(',', '')
}
