import { expect, type APIRequestContext, type Page } from '@playwright/test'

export interface Org { id: number; slug: string; name: string; updated_at: string }

let n = 0
/** A name whose last word is unique, so a search for that word finds one organisation. */
export function unique(base: string): string {
  n += 1
  return `${base} ${Date.now().toString(36)}x${n}`
}

export async function newOrg(request: APIRequestContext, name: string, extra: Record<string, unknown> = {}): Promise<Org> {
  const r = await request.post('/api/orgs', { data: { name, ...extra } })
  expect(r.ok()).toBeTruthy()
  return r.json()
}

/** Opens every day the calendar has folded behind See all. The tests share one database, so today is often busy. */
export async function openBusyDays(page: Page): Promise<void> {
  await expect(page.locator('[data-slot=calendar-row]').first()).toBeVisible()
  const seeAll = page.getByRole('button', { name: /^See all \(\d+\)$/ })
  while (await seeAll.count()) await seeAll.first().click()
}

/** A day of its own for each project (phone, desktop). Both run on one database, so two tests that use the same day
 * would put four items on it, and a day with four folds behind See all. `month` is YYYY-MM. */
export function ownDay(month: string, project: string): string {
  return `${month}-${project === 'phone' ? '08' : '09'}`
}
