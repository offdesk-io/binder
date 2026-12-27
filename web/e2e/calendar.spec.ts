import { expect, test } from '@playwright/test'
import { newOrg, openBusyDays, ownDay, unique } from './helpers'

// The tests share one database, and a step ticked off logs an entry on today, so each test works in a month of its
// own: 2031-03 (busy day), 2031-04 (drag), 2031-07 (shows a step and a call), 2031-08 (tick), 2031-11 (Add new).
// The phone and the desktop run on one database, so each also takes its own day in the month.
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
  const items = page.locator('[data-slot=calendar-row]').filter({ hasText: name })
  await expect(items).toHaveCount(2)
  await expect(page.getByRole('heading', { name: /Next steps (with|\/) ?no date/ })).toBeVisible()
  await expect(page.getByRole('button', { name: undated })).toBeVisible()
  // The page never scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `test-results/shots/calendar-${info.project.name}.png`, fullPage: true })

  await page.getByRole('radio', { name: 'Logged' }).click()
  await openBusyDays(page)
  await expect(page).toHaveURL(/show=logged/)
  await expect(items).toHaveCount(1)
  await expect(items).toContainText('Call')
  await expect(page.getByRole('heading', { name: /Next steps (with|\/) ?no date/ })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `test-results/shots/calendar-logged-${info.project.name}.png` })
  await page.getByRole('radio', { name: 'Next steps' }).click()
  await openBusyDays(page)
  await expect(page).toHaveURL(/show=steps/)
  await expect(items).toHaveCount(1)
  await expect(items).toContainText('Message')
  await expect(page.getByRole('button', { name: undated })).toBeVisible()
  await page.getByRole('radio', { name: 'All' }).click()
  await openBusyDays(page)
  await expect(page).not.toHaveURL(/show=/)
  await expect(items).toHaveCount(2)

  await items.filter({ hasText: 'Message' }).click()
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

test('a next step is ticked off from its card, and the card reads as one line', async ({ page, request }, info) => {
  const name = unique('Tick Studio')
  const org = await newOrg(request, name, { next_step: 'Send the quote', next_step_due: ownDay('2031-08', info.project.name) })
  await page.goto('/calendar?month=2031-08')
  await openBusyDays(page)
  const card = page.locator('[data-slot=calendar-row]').filter({ hasText: name })
  await expect(card).toHaveText(`Message ${name}`)
  await page.screenshot({ path: `test-results/shots/calendar-line-${info.project.name}.png`, fullPage: true })
  await page.getByRole('checkbox', { name: `Mark done: Message ${name}` }).click()
  await expect(page.getByRole('checkbox', { name: `Mark done: Message ${name}` })).toHaveCount(0)
  // The step is gone from its day, and its log entry, "Done: ...", is in the record's history.
  await expect(card).toHaveCount(0)
  await expect.poll(async () => JSON.stringify(await (await request.get(`/api/orgs/${org.id}/timeline`)).json())).toContain('Send the quote')
})

test('a busy day folds behind See all and opens in place', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone lists a day whole')
  // From 1200px up the month fills the window and a day scrolls inside itself, so the fold is for narrower windows.
  await page.setViewportSize({ width: 1100, height: 800 })
  // A month of its own, so the other tests' items are not on these days.
  const names = [0, 1, 2, 3].map((n) => unique(`Busy ${n}`))
  for (const n of names) await newOrg(request, n, { next_step: 'Chase', next_step_due: '2031-03-14' })
  await page.goto('/calendar?month=2031-03')
  const shown = page.locator('td [data-slot=calendar-row]').filter({ hasText: 'Message' })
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
  const card = page.locator('[data-slot=calendar-row]').filter({ hasText: name })
  await expect(card).toHaveCount(1)
  // The keyboard way: Space picks the card up, an arrow carries it a day, Space puts it down.
  await card.locator('xpath=ancestor::li[@data-slot="calendar-item"]').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect.poll(async () => (await (await request.get(`/api/orgs/${org.id}`)).json()).next_step_due).toBe('2031-04-12')
  // The card now sits on the 12th.
  await expect(page.locator('td[data-day="2031-04-12"] [data-slot=calendar-row]').filter({ hasText: name })).toHaveCount(1)
  await expect(page.locator('td[data-day="2031-04-10"] [data-slot=calendar-row]').filter({ hasText: name })).toHaveCount(0)
})

test('a step with no date is dragged from its column onto a day and takes that date', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone cannot drag')
  const name = unique('Undated Studio')
  const org = await newOrg(request, name, { next_step: 'Fix a date' })
  await page.goto('/calendar?month=2031-09')
  const card = page.locator('[data-slot="undated"] li').filter({ hasText: name })
  await expect(card).toHaveCount(1)
  await card.dragTo(page.locator('td[data-day="2031-09-11"]'))
  await expect.poll(async () => (await (await request.get(`/api/orgs/${org.id}`)).json()).steps[0].due).toBe('2031-09-11')
  await expect(page.locator('td[data-day="2031-09-11"] [data-slot=calendar-row]').filter({ hasText: name })).toHaveCount(1)
  await expect(page.locator('[data-slot="undated"] li').filter({ hasText: name })).toHaveCount(0)
})

test('on a large screen the month fills the window and a busy day scrolls inside itself', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone lists days')
  const names = [0, 1, 2, 3, 4, 5].map((n) => unique(`Crowd ${n}`))
  for (const n of names) await newOrg(request, n, { next_step: 'Chase', next_step_due: '2031-10-14' })
  await page.goto('/calendar?month=2031-10')
  const view = page.locator('[data-slot=calendar-page]')
  await expect(page.locator('td[data-day="2031-10-14"] [data-slot=calendar-row]')).toHaveCount(6)
  await expect(page.getByRole('button', { name: /See all/ })).toHaveCount(0)
  const viewport = page.viewportSize()!
  const box = (await view.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
  const rows = await page.locator('[data-slot=calendar-table] tbody tr').evaluateAll((trs) => trs.map((tr) => Math.round(tr.getBoundingClientRect().height)))
  expect(Math.max(...rows) - Math.min(...rows)).toBeLessThanOrEqual(1)
  const items = page.locator('td[data-day="2031-10-14"] [data-slot=calendar-day-items]')
  expect(await items.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await page.screenshot({ path: `test-results/shots/calendar-fill-${info.project.name}.png` })
})

test('Add new picks an organisation, adds its next step there, and the month shows it', async ({ page, request }, info) => {
  const name = unique('Picked Studio')
  const org = await newOrg(request, name)
  const day = ownDay('2031-11', info.project.name)
  await page.goto('/calendar?month=2031-11')
  await page.getByRole('button', { name: 'Add new' }).click()
  const picker = page.getByRole('dialog', { name: 'Add a next step' })
  await picker.getByRole('combobox', { name: 'Find an organisation' }).fill(name.split(' ').pop()!)
  await picker.getByRole('option').filter({ hasText: name }).click()
  const form = page.getByRole('dialog', { name: 'Add' })
  await expect(form).toContainText(name)
  await expect(picker).toHaveCount(0)
  await form.getByLabel(/^Date/).fill(day)
  await form.getByLabel(/What's next/).fill('Book the workshop')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('[data-slot=calendar-row]').filter({ hasText: name })).toHaveCount(1)
  const steps = (await (await request.get(`/api/orgs/${org.id}`)).json()).steps
  expect(steps.map((s: { text: string; due: string }) => [s.text, s.due])).toEqual([['Book the workshop', day]])
})

test('at 1440 by 900 the month fits the window without the page scrolling, and a long title leaves room in its row', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone lists days')
  await page.setViewportSize({ width: 1440, height: 900 })
  const name = unique('A Very Long Organisation Name Studio')
  await newOrg(request, name, { next_step: 'Review the quote', next_step_due: '2031-11-12' })
  await newOrg(request, unique('No Date Studio'), { next_step: 'Pick a day' }) // the column beside the grid narrows the days
  await page.goto('/calendar?month=2031-11')
  const text = page.locator('td[data-day="2031-11-12"] [data-slot=calendar-row-open]')
  await expect(text).toHaveText(`Message ${name}`)
  await expect.poll(async () => (await text.boundingBox())!.width).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: `test-results/shots/calendar-1440-${info.project.name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)
  // And a shorter, narrower window, where the bars above the grid take more of it.
  await page.setViewportSize({ width: 1200, height: 700 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)
})

test('a next step dragged onto a day of the next month keeps that date after a reload', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'the phone lists days and cannot drag')
  // 2032-01's grid runs from 29 December to 1 February, a month no other test uses.
  const name = unique('Gray Studio')
  const org = await newOrg(request, name, { next_step: 'Over the edge', next_step_due: '2032-01-29' })
  await page.goto('/calendar?month=2032-01')
  const card = page.locator('[data-slot=calendar-row]').filter({ hasText: name })
  await card.dragTo(page.locator('td[data-day="2032-02-01"]'))
  await expect.poll(async () => (await (await request.get(`/api/orgs/${org.id}`)).json()).next_step_due).toBe('2032-02-01')
  await page.reload()
  await expect(page.locator('td[data-day="2032-02-01"] [data-slot=calendar-row]').filter({ hasText: name })).toHaveCount(1)
})
