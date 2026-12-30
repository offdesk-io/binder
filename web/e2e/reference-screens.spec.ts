// Captures the reference screens (and one changed page) for QA to compare side
// by side with a rebuild. Runs on the throwaway e2e database, so the data is
// made up here, never the live site.
//
//   SHOT_SET=reference npx playwright test reference-screens   # the five screens
//
// Without SHOT_SET it is skipped, so the browser suite in CI never runs it.
//   SHOT_SET=changed CHANGED_URL=/people npx playwright test reference-screens
//
// Shots land in web/screenshots/<SHOT_SET>/<screen>-<project>.png (projects are
// phone and desktop). DARK=1 captures the dark theme too.
import { expect, test } from '@playwright/test'
import { newOrg, unique } from './helpers'

declare const process: { env: Record<string, string | undefined> }

// A capture tool run by hand, not a check: it runs only when SHOT_SET says which set to capture.
test.skip(!process.env.SHOT_SET, 'capture tool: set SHOT_SET to run it')

test('reference screens', async ({ page, request }) => {
  const set = process.env.SHOT_SET!
  const out = `screenshots/${set}`
  const dark = process.env.DARK === '1'
  if (dark) await page.addInitScript(() => document.documentElement.classList.add('dark'))

  // Made-up data: one lead with a starred contact, one client, one referrer.
  const lead = await newOrg(request, unique('Northwind'))
  const person = await (
    await request.post(`/api/orgs/${lead.id}/contacts`, { data: { name: unique('Marta'), postal_address: '1 Example Street' } })
  ).json()
  await request.post(`/api/contacts/${person.id}/star`, { data: { connector: true, updated_at: person.updated_at } })
  await newOrg(request, unique('Bluefin'), { kind: 'client', status: 'won' })
  await newOrg(request, unique('Ada'), { kind: 'referrer', status: 'active' })

  const project = test.info().project.name
  const shot = async (name: string) => {
    await page.screenshot({ path: `${out}/${name}-${project}${dark ? '-dark' : ''}.png`, fullPage: true })
  }

  await page.goto('/partners')
  await shot('list')
  await page.goto('/leads')
  await page.waitForSelector('[data-slot="board-item"]')
  await shot('board')
  await page.goto('/')
  await page.waitForSelector('[data-testid="figures"]')
  await shot('overview')
  await page.goto('/leads')
  await page.waitForSelector('[data-slot="board-item"]')
  await page.getByRole('listitem').first().click()
  await page.waitForSelector('[data-slot="sheet-content"]')
  await shot('drawer')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Add new' }).click()
  await page.waitForSelector('[data-slot="dialog-content"]')
  await shot('form')

  if (process.env.CHANGED_URL) {
    await page.goto(process.env.CHANGED_URL)
    await page.waitForTimeout(800)
    await shot('changed')
  }
  expect(true).toBe(true)
})
