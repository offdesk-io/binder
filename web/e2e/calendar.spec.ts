import { expect, test } from '@playwright/test'
import { newOrg, openBusyDays, unique } from './helpers'

/** Today, as YYYY-MM-DD in the server's default zone. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date())

test('the calendar shows a next step and a logged call, and opens the organisation', async ({ page, request }, info) => {
  const name = unique('Calendar Studio')
  const org = await newOrg(request, name, { next_step: 'Send the proposal', next_step_due: today() })
  const undated = unique('Someday Studio')
  await newOrg(request, undated, { next_step: 'Think about it' })
  const logged = await request.post(`/api/orgs/${org.id}/interactions`, { data: { type: 'call', summary: 'Talked budgets' } })
  expect(logged.ok()).toBeTruthy()

  await page.goto('/')
  await page.getByRole('link', { name: 'Calendar', exact: true }).click()
  await expect(page).toHaveURL(/\/calendar$/)
  await openBusyDays(page)
  const items = page.getByRole('button').filter({ hasText: name })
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
  await expect(page).toHaveURL(/\/calendar$/)
  await expect(items).toHaveCount(2)

  await items.filter({ hasText: 'Next step' }).click()
  await expect(page.getByRole('dialog', { name })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`org=${org.slug}`))
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/)
  await expect(items).toHaveCount(0)
  await page.getByRole('button', { name: 'Today' }).click()
  await openBusyDays(page)
  await expect(items).toHaveCount(2)
})

test('a next step is ticked off from its card, and the card reads as one line', async ({ page, request }, info) => {
  const name = unique('Tick Studio')
  await newOrg(request, name, { next_step: 'Send the quote', next_step_due: today() })
  await page.goto('/calendar')
  await openBusyDays(page)
  const card = page.getByRole('button').filter({ hasText: name })
  await expect(card).toHaveText(`Next step > ${name} > Send the quote`)
  await page.screenshot({ path: `test-results/shots/calendar-line-${info.project.name}.png`, fullPage: true })
  await page.getByRole('checkbox', { name: `Mark done: ${name}` }).click()
  await expect(page.getByRole('checkbox', { name: `Mark done: ${name}` })).toHaveCount(0)
  // The step is gone and its log entry, "Done: ...", is on today.
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Note')
  await expect(card).toContainText('Done: Send the quote')
})

test('a busy day folds behind See all and opens in place', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone lists a day whole')
  // A month of its own, so the other tests' items are not on these days.
  const names = [0, 1, 2, 3].map((n) => unique(`Busy ${n}`))
  for (const n of names) await newOrg(request, n, { next_step: 'Chase', next_step_due: '2031-03-14' })
  await page.goto('/calendar?month=2031-03')
  const shown = page.getByRole('button').filter({ hasText: 'Next step >' })
  const seeAll = page.getByRole('button', { name: 'See all (4)' })
  await expect(shown).toHaveCount(3)
  await seeAll.click()
  await expect(shown).toHaveCount(4)
  await page.getByRole('button', { name: 'Show fewer' }).click()
  await expect(shown).toHaveCount(3)
})
