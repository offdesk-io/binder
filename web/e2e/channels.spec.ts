import { expect, test } from '@playwright/test'
import { newOrg, unique } from './helpers'

test('a planned video call, ticked, reads as a video call on the timeline', async ({ page, request }, info) => {
  const org = await newOrg(request, unique('Video Studio'))
  await page.goto(`/o/${org.slug}`)
  await page.getByRole('button', { name: 'Add next step' }).click()
  const form = page.getByRole('dialog', { name: 'Add' })
  await form.getByRole('radiogroup', { name: 'How' }).getByRole('radio', { name: 'Video' }).click()
  await form.getByLabel(/What's next/).fill('Walk through the plan')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)

  const steps = page.locator('#next-steps')
  await expect(steps.getByText('Video call')).toBeVisible()
  await steps.getByRole('checkbox', { name: 'Mark done: Walk through the plan' }).click()
  await expect(page.locator('#timeline').getByText('Video call')).toBeVisible()
  await expect(steps.getByText('No next steps.')).toBeVisible()
  await page.screenshot({ path: `test-results/shots/channels-${info.project.name}.png` })
})
