import { expect, test } from '@playwright/test'
import { newOrg, openBusyDays, ownDay, unique } from './helpers'

// The tests share one database, and a step ticked off logs an entry on today, so each test works in a month of its
// own: 2031-03 (busy day), 2031-04 (drag), 2031-07 (shows a step and a call), 2031-08 (tick). The phone and the
// desktop run on one database, so each also takes its own day in the month.
test('the calendar shows a next step and a logged call, and opens the organisation', async ({ page, request }, info) => {
  const name = unique('Calendar Studio')
  const org = await newOrg(request, name, { next_step: 'Send the proposal', next_step_due: ownDay('2031-07', info.project.name) })
  const undated = unique('Someday Studio')
  await newOrg(request, undated, { next_step: 'Think about it' })
  const logged = await request.post(`/api/orgs/${org.id}/interactions`, { data: { type: 'call', summary: 'Talked budgets', happened_at: `${ownDay('2031-07', info.project.name)}T10:00:00.000000+00:00` } })
  expect(logged.ok()).toBeTruthy()

  await page.goto('/')
  await page.getByRole('link', { name: 'Calendar', exact: true }).click()
  await expect(page).toHaveURL(/\/calendar$/)
  await page.goto('/calendar?month=2031-07')
  await openBusyDays(page)
  const items = page.locator('.tn-custom-event').filter({ hasText: name })
  await expect(items).toHaveCount(2)
  await expect(page.getByRole('heading', { name: /Next steps with no date/ })).toBeVisible()
  await expect(page.getByRole('link', { name: undated })).toBeVisible()
  // The page never scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `test-results/shots/calendar-${info.project.name}.png`, fullPage: true })

  await page.getByRole('radio', { name: 'Logged' }).click()
  await openBusyDays(page)
  await expect(page).toHaveURL(/show=logged/)
  await expect(items).toHaveCount(1)
  await expect(items).toContainText('Call')
  await expect(page.getByRole('heading', { name: /Next steps with no date/ })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `test-results/shots/calendar-logged-${info.project.name}.png` })
  await page.getByRole('radio', { name: 'Next steps' }).click()
  await openBusyDays(page)
  await expect(page).toHaveURL(/show=steps/)
  await expect(items).toHaveCount(1)
  await expect(items).toContainText('Next step')
  await expect(page.getByRole('link', { name: undated })).toBeVisible()
  await page.getByRole('radio', { name: 'All' }).click()
  await openBusyDays(page)
  await expect(page).not.toHaveURL(/show=/)
  await expect(items).toHaveCount(2)

  await items.filter({ hasText: 'Next step' }).click()
  await expect(page.getByRole('dialog', { name })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`org=${org.slug}`))
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/)
  await expect(items).toHaveCount(0)
  await page.getByRole('button', { name: 'Previous month' }).click()
  await openBusyDays(page)
  await expect(items).toHaveCount(2)
})

test('a next step is ticked off from its card, and the card reads as the step card', async ({ page, request }, info) => {
  const name = unique('Tick Studio')
  const org = await newOrg(request, name, { next_step: 'Send the quote', next_step_due: ownDay('2031-08', info.project.name) })
  await page.goto('/calendar?month=2031-08')
  await openBusyDays(page)
  const card = page.locator('.tn-custom-event').filter({ hasText: name })
  await expect(card).toHaveText(`Next step${name}Send the quote`)
  await page.screenshot({ path: `test-results/shots/calendar-line-${info.project.name}.png`, fullPage: true })
  await page.getByRole('checkbox', { name: `Mark done: ${name}` }).click()
  await expect(page.getByRole('checkbox', { name: `Mark done: ${name}` })).toHaveCount(0)
  // The step is gone from its day, and its log entry, "Done: ...", is in the record's history.
  await expect(card).toHaveCount(0)
  await expect.poll(async () => JSON.stringify(await (await request.get(`/api/orgs/${org.id}/timeline`)).json())).toContain('Done: Send the quote')
})

test('a busy day folds behind See all and opens in place', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone lists a day whole')
  // A month of its own, so the other tests' items are not on these days.
  const names = [0, 1, 2, 3].map((n) => unique(`Busy ${n}`))
  for (const n of names) await newOrg(request, n, { next_step: 'Chase', next_step_due: '2031-03-14' })
  await page.goto('/calendar?month=2031-03')
  const shown = page.locator('.tn-custom-event').filter({ hasText: 'Next step' })
  const seeAll = page.getByRole('button', { name: 'See all (4)' })
  await expect(shown).toHaveCount(3)
  await seeAll.click()
  await expect(shown).toHaveCount(4)
  await page.getByRole('button', { name: 'Show fewer' }).click()
  await expect(shown).toHaveCount(3)
})

test('a next step dragged to another day changes its due date', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone lists days and cannot drag')
  // A month of its own, so the other tests' items are not on these days.
  const name = unique('Drag Studio')
  const org = await newOrg(request, name, { next_step: 'Move me', next_step_due: '2031-04-10' })
  await page.goto('/calendar?month=2031-04')
  const card = page.locator('.tn-custom-event').filter({ hasText: name })
  await expect(card).toHaveCount(1)
  // The keyboard way: Space picks the card up, an arrow carries it a day, Space puts it down.
  await card.locator('xpath=ancestor::li[contains(@class, "tenon-calendar-view__item")]').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect.poll(async () => (await (await request.get(`/api/orgs/${org.id}`)).json()).next_step_due).toBe('2031-04-12')
  // The card now sits on the 12th.
  await expect(page.locator('td[data-day="2031-04-12"] .tn-custom-event').filter({ hasText: name })).toHaveCount(1)
  await expect(page.locator('td[data-day="2031-04-10"] .tn-custom-event').filter({ hasText: name })).toHaveCount(0)
})
