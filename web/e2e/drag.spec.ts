import { expect, test, type Page } from '@playwright/test'
import { newOrg, unique } from './helpers'

// Dragging with the pointer on the Leads board. A phone has no pointer drag.
test.beforeEach(({}, info) => { test.skip(info.project.name === 'phone', 'the phone cannot drag') })

const column = (page: Page, stage: string) => page.locator(`[data-board-column="${stage}"]`)
const card = (page: Page, name: string) => page.locator('[data-board-item]', { has: page.getByRole('link', { name }) })
const ghost = (page: Page) => page.locator('[data-slot=drop-ghost]')
/** The place of what matches among the cards a column shows, counting from 0, or -1. */
const place = (page: Page, stage: string, what: string) => column(page, stage).locator('[data-slot=board-column-body]')
  .evaluate((el, what) => [...el.children].filter((c) => c.getClientRects().length).findIndex((c) => c.matches(what)), what)

/** Picks the card up. The pages here are filtered to one test's own cards, since the tests share one database. */
async function lift(page: Page, name: string) {
  const box = (await card(page, name).boundingBox())!
  const [x, y] = [box.x + box.width * 0.7, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 6, y + 4)
  return box
}

test('a card dragged to another stage lands where the ghost was, and stays there', async ({ page, request }) => {
  const word = unique('Ghost').split(' ')[1]
  const name = `Mid ${word}`
  const org = await newOrg(request, name)
  await newOrg(request, `Aaa ${word}`, { status: 'contacted' })
  await newOrg(request, `Zzz ${word}`, { status: 'contacted' })
  await newOrg(request, `Yyy ${word}`, { status: 'contacted', next_step: 'Call', next_step_due: '2032-01-05' })
  await page.goto(`/leads?q=${word}`)
  const box = await lift(page, name)
  const over = (await column(page, 'contacted').boundingBox())!
  await page.mouse.move(over.x + 100, over.y + 120, { steps: 8 })
  await expect(ghost(page)).toHaveCount(1)
  expect(Math.abs((await ghost(page).boundingBox())!.height - box.height)).toBeLessThan(1)
  // After the one with a date and the A, before the Z.
  expect(await place(page, 'contacted', '[data-slot=drop-ghost]')).toBe(2)
  await page.mouse.up()
  const item = `[data-board-item="${org.id}"]`
  await expect.poll(() => place(page, 'contacted', item)).toBe(2)
  await expect(ghost(page)).toHaveCount(0)
  await expect.poll(async () => (await (await request.get(`/api/orgs/${org.id}`)).json()).status).toBe('contacted')
  await page.reload()
  await expect(card(page, name)).toBeVisible()
  expect(await place(page, 'contacted', item)).toBe(2)
})

test('Escape puts a dragged card back, and a flick on to the head or the foot of a stage lands', async ({ page, request }) => {
  const word = unique('Flick').split(' ')[1]
  const name = `Quick ${word}`
  const org = await newOrg(request, name)
  await page.goto(`/leads?q=${word}`)
  await expect(card(page, name)).toBeVisible()
  await lift(page, name)
  const over = (await column(page, 'contacted').boundingBox())!
  await page.mouse.move(over.x + 100, over.y + 150, { steps: 3 })
  await expect(ghost(page)).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(ghost(page)).toHaveCount(0)
  await expect(column(page, 'lead').getByRole('link', { name })).toBeVisible()

  for (const [stage, part] of [['contacted', 'board-column-head'], ['lead', 'board-column-footer']]) {
    await lift(page, name)
    const box = (await column(page, stage).locator(`[data-slot=${part}]`).boundingBox())!
    await page.mouse.move(box.x + 60, box.y + box.height / 2)
    await page.mouse.up()
    await expect(column(page, stage).getByRole('link', { name })).toBeVisible()
    await expect.poll(async () => (await (await request.get(`/api/orgs/${org.id}`)).json()).status).toBe(stage)
  }
})

test('quick moves with their saves still on the way each stay in their own stage, the same card moved twice too', async ({ page, request }) => {
  const word = unique('Several').split(' ')[1]
  const stages = ['contacted', 'in_conversation', 'proposal_sent', 'contacted']
  const orgs: Awaited<ReturnType<typeof newOrg>>[] = []
  for (const n of ['One', 'Two', 'Three', 'Four']) orgs.push(await newOrg(request, `${n} ${word}`))
  await page.route('**/api/orgs/*', async (route) => {
    if (route.request().method() === 'PATCH') await new Promise((r) => setTimeout(r, 700))
    await route.continue()
  })
  await page.goto(`/leads?q=${word}`)
  await expect(card(page, `One ${word}`)).toBeVisible()
  const flick = async (name: string, stage: string) => {
    await lift(page, name)
    const over = (await column(page, stage).boundingBox())!
    await page.mouse.move(over.x + 100, over.y + 150)
    await page.mouse.up()
  }
  for (const [i, stage] of stages.entries()) await flick(orgs[i]!.name, stage)
  // Again, before its first save is back.
  await flick(orgs[3]!.name, 'proposal_sent')
  stages[3] = 'proposal_sent'
  const shown = async () => {
    for (const [i, stage] of stages.entries()) await expect(column(page, stage).getByRole('link', { name: orgs[i]!.name })).toBeVisible()
  }
  await shown()
  for (const [i, stage] of stages.entries()) {
    await expect.poll(async () => (await (await request.get(`/api/orgs/${orgs[i]!.id}`)).json()).status).toBe(stage)
  }
  await page.reload()
  await shown()
})
