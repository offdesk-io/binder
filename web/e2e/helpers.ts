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
  await expect(page.locator('button.tn-custom-event').first()).toBeVisible()
  const seeAll = page.getByRole('button', { name: /^See all \(\d+\)$/ })
  while (await seeAll.count()) await seeAll.first().click()
}
