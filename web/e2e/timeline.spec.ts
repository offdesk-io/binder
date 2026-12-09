import { expect, test } from '@playwright/test'
import { newOrg, unique } from './helpers'

test('next steps added on the record page are ticked into the history, and the next one comes up', async ({ page, request }, info) => {
  const name = unique('Plan Studio')
  const org = await newOrg(request, name, { next_step: 'Send the proposal', next_step_due: '2030-01-10' })
  await page.goto(`/o/${org.slug}`)
  const section = page.locator('#next-steps')
  const steps = section.getByRole('list', { name: 'Next steps' })
  await expect(steps.getByRole('listitem')).toHaveCount(1)
  const dialog = page.getByRole('dialog')

  // A later dated step goes after it, an undated one last, and an earlier one first.
  for (const [text, type, due] of [['Book the workshop', 'Meeting', '2030-01-20'], ['Ask for a referral', 'Note', ''],
    ['Call Bo first', 'Call', '2030-01-05']]) {
    await section.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(dialog.getByRole('radio', { name: 'Next step' })).toBeChecked()
    await dialog.getByLabel("What's next").fill(text)
    await dialog.getByRole('radio', { name: type }).click()
    if (due) await dialog.getByLabel('Date').fill(due)
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    await expect(steps.getByText(text)).toBeVisible()
  }
  await expect(steps.getByRole('listitem')).toHaveText([/Call Bo first/, /Send the proposal/, /Book the workshop/, /Ask for a referral/])
  await page.screenshot({ path: `test-results/shots/timeline-${info.project.name}.png`, fullPage: true })

  const timeline = page.locator('#timeline')
  await steps.getByRole('checkbox', { name: 'Mark done: Call Bo first' }).click()
  await expect(timeline.getByText('Done: Call Bo first')).toBeVisible()
  await expect(steps.getByRole('listitem')).toHaveCount(3)

  // Edit then delete the last one.
  await steps.getByRole('button', { name: 'Edit step: Ask for a referral' }).click()
  await expect(dialog.getByRole('radio', { name: 'Next step' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await dialog.getByRole('button', { name: 'Delete this step' }).click()
  await expect(steps.getByRole('listitem')).toHaveCount(2)

  // A past step from the Timeline's own Add.
  await timeline.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(dialog.getByRole('radio', { name: 'Past step' })).toBeChecked()
  await dialog.getByLabel('What happened').fill('Met at the fair')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(timeline.getByText('Met at the fair')).toBeVisible()
})
