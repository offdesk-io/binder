import { expect, test } from '@playwright/test'
import { newOrg, unique } from './helpers'

test('steps planned on the record page are ticked into the history, and the next one comes up', async ({ page, request }, info) => {
  const name = unique('Plan Studio')
  const org = await newOrg(request, name, { next_step: 'Send the proposal', next_step_due: '2030-01-10' })
  await page.goto(`/o/${org.slug}`)
  const timeline = page.locator('#timeline')
  const steps = timeline.getByRole('list', { name: 'Planned steps' })
  await expect(steps.getByRole('listitem')).toHaveCount(1)

  // A later dated step goes after it, an undated one last, and an earlier one first.
  for (const [text, type, due] of [['Book the workshop', 'Meeting', '2030-01-20'], ['Ask for a referral', 'Note', ''],
    ['Call Bo first', 'Call', '2030-01-05']]) {
    await timeline.getByRole('button', { name: 'Plan a step' }).click()
    await timeline.getByLabel('New step').fill(text)
    await timeline.getByLabel('Type').selectOption(type)
    if (due) await timeline.getByLabel('Due').fill(due)
    await timeline.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(steps.getByText(text)).toBeVisible()
  }
  await expect(steps.getByRole('listitem')).toHaveText([/Call Bo first/, /Send the proposal/, /Book the workshop/, /Ask for a referral/])
  await expect(page.locator('.tn-custom-facts')).toContainText('Call Bo first')
  await page.screenshot({ path: `test-results/shots/timeline-${info.project.name}.png`, fullPage: true })

  await steps.getByRole('checkbox', { name: 'Mark done: Call Bo first' }).click()
  await expect(timeline.getByText('Done: Call Bo first')).toBeVisible()
  await expect(steps.getByRole('listitem')).toHaveCount(3)
  await expect(page.locator('.tn-custom-facts')).toContainText('Send the proposal')

  // Edit then delete the last one.
  await steps.getByRole('button', { name: 'Edit step: Ask for a referral' }).click()
  await timeline.getByRole('button', { name: 'Delete', exact: true }).click()
  await timeline.getByRole('button', { name: 'Delete this step' }).click()
  await expect(steps.getByRole('listitem')).toHaveCount(2)
})
