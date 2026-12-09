import { expect, test } from '@playwright/test'
import { newOrg, openBusyDays, ownDay, unique } from './helpers'

test('ticking a next step in the drawer logs it, clears it and updates the calendar behind', async ({ page, request }, info) => {
  const name = unique('Done Studio')
  const org = await newOrg(request, name, { next_step: 'Send the proposal', next_step_due: ownDay('2031-05', info.project.name) })
  // A month of its own, so the other tests' items are not on this day, and the entry the tick logs lands on today.
  await page.goto('/calendar?month=2031-05')
  await openBusyDays(page)
  await page.locator('button.tn-custom-event').filter({ hasText: name }).click()
  const drawer = page.getByRole('dialog', { name })
  const steps = drawer.locator('#next-steps')
  const tick = steps.getByRole('checkbox', { name: 'Mark done: Send the proposal' })
  await expect(tick).toBeVisible()
  await expect(drawer.getByLabel('Next step', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: `test-results/shots/mark-done-${info.project.name}.png` })

  await tick.click()
  await expect(drawer.getByText('Done: Send the proposal')).toBeVisible()
  await expect(steps.getByText('No next steps.')).toBeVisible()
  await expect(page.locator('button.tn-custom-event').filter({ hasText: name })).toHaveCount(0)
  await expect.poll(async () => JSON.stringify(await (await request.get(`/api/orgs/${org.id}/timeline`)).json())).toContain('Done: Send the proposal')
})
