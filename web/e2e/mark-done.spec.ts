import { expect, test } from '@playwright/test'
import { newOrg, unique } from './helpers'

/** Today, as YYYY-MM-DD in the server's default zone. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date())

test('Mark done in the drawer logs the step, clears it and updates the calendar behind', async ({ page, request }, info) => {
  const name = unique('Done Studio')
  const org = await newOrg(request, name, { next_step: 'Send the proposal', next_step_due: today() })
  await page.goto(`/calendar?org=${org.slug}`)
  const drawer = page.getByRole('dialog', { name })
  const button = drawer.getByRole('button', { name: 'Mark done' })
  await expect(button).toBeVisible()
  await page.screenshot({ path: `test-results/shots/mark-done-${info.project.name}.png` })

  // Typing that has not been saved is saved by the press, which marks nothing.
  await drawer.getByLabel('Next step', { exact: true }).fill('Send the final proposal')
  await button.click()
  await expect(drawer.getByText(/Not marked done yet/)).toBeVisible()
  await expect(drawer.getByLabel('Next step', { exact: true })).toHaveValue('Send the final proposal')

  await button.click()
  await expect(drawer.getByText('Done: Send the final proposal')).toBeVisible()
  await expect(drawer.getByLabel('Next step', { exact: true })).toHaveValue('')
  await expect(button).toHaveCount(0)
  const behind = page.locator('button.tn-custom-event').filter({ hasText: name })
  await expect(behind).toHaveCount(1)
  await expect(behind).toContainText('Note')
})
