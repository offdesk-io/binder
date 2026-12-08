import { expect, test } from '@playwright/test'
import { newOrg, openBusyDays, ownDay, unique } from './helpers'

test('Mark done in the drawer logs the step, clears it and updates the calendar behind', async ({ page, request }, info) => {
  const name = unique('Done Studio')
  const org = await newOrg(request, name, { next_step: 'Send the proposal', next_step_due: ownDay('2031-05', info.project.name) })
  // A month of its own, so the other tests' items are not on this day, and the entry the press logs lands on today.
  await page.goto('/calendar?month=2031-05')
  await openBusyDays(page)
  await page.locator('button.tn-custom-event').filter({ hasText: name }).click()
  const drawer = page.getByRole('dialog', { name })
  const button = drawer.getByRole('button', { name: 'Mark done' })
  await expect(button).toBeVisible()
  await page.screenshot({ path: `test-results/shots/mark-done-${info.project.name}.png` })

  // Typing that has not been saved is saved by the press, which marks nothing.
  await drawer.getByLabel('Next step', { exact: true }).fill('Send the final proposal')
  await button.click()
  await expect(drawer.getByText(/Not marked done yet/)).toBeVisible()
  await expect(drawer.getByLabel('Next step', { exact: true })).toHaveValue('Send the final proposal')

  // Typing again under the warning: the button stays put, so the press counts and the warning comes back.
  await drawer.getByLabel('Next step', { exact: true }).fill('Send the last proposal')
  const at = await button.boundingBox()
  await button.click()
  await expect(drawer.getByText(/Not marked done yet/)).toBeVisible()
  await expect(drawer.getByLabel('Next step', { exact: true })).toHaveValue('Send the last proposal')
  await expect.poll(async () => (await button.boundingBox())?.y).toBe(at?.y)

  // While it is on its way the fields are closed.
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/next-step/done', async (route) => { await held; await route.continue() })
  await button.click()
  await expect(drawer.getByLabel('Next step', { exact: true })).toBeDisabled()
  await expect(drawer.getByLabel('Next step due')).toBeDisabled()
  release()
  await expect(drawer.getByText('Done: Send the last proposal')).toBeVisible()
  await expect(drawer.getByLabel('Next step', { exact: true })).toHaveValue('')
  await expect(button).toHaveCount(0)
  await expect(page.locator('button.tn-custom-event').filter({ hasText: name })).toHaveCount(0)
  await expect.poll(async () => JSON.stringify(await (await request.get(`/api/orgs/${org.id}/timeline`)).json())).toContain('Done: Send the last proposal')
  await expect(drawer.getByLabel('Next step', { exact: true })).toBeEnabled()
})
