import { expect, test } from '@playwright/test'
import { newOrg, unique } from './helpers'

const BAR = 49

test('on a phone the search is an icon that opens across the bar', async ({ page, request }, info) => {
  const name = unique('Tapped Studio')
  await newOrg(request, name)
  await page.goto('/leads')
  const bar = page.getByRole('banner')
  const field = page.getByRole('searchbox', { name: 'Search', exact: true })
  const icon = bar.getByRole('button', { name: 'Search', exact: true })
  expect((await bar.boundingBox())!.height).toBe(BAR)
  if (info.project.name !== 'phone') {
    await expect(field).toBeVisible()
    await expect(icon).toBeHidden()
    return
  }
  await expect(field).toBeHidden()
  await icon.tap()
  await expect(field).toBeFocused()
  // The rest of the bar is out of the way, and out of the Tab order.
  await expect(bar.getByRole('button', { name: /^Account/ })).toBeHidden()
  await expect.poll(async () => (await field.boundingBox())!.width).toBeGreaterThan(300)
  expect((await bar.boundingBox())!.height).toBe(BAR)

  await page.keyboard.type(name.split(' ').pop()!)
  await expect(page).toHaveURL(/\/search\?q=/)
  await expect(page.getByRole('link', { name })).toBeVisible()
  await page.reload()
  await expect(field).toBeVisible()
  await expect(field).toHaveValue(name.split(' ').pop()!)

  await bar.getByRole('button', { name: 'Close search' }).tap()
  await expect(field).toBeHidden()
  await expect(icon).toBeFocused()
  await expect(page).toHaveURL(/\/search$/)

  // Left empty it closes by itself, and so it does on Escape.
  await icon.tap()
  await page.locator('main').tap({ position: { x: 100, y: 400 } })
  await expect(field).toBeHidden()
  await icon.tap()
  await page.keyboard.press('Escape')
  await expect(field).toBeHidden()
  await expect(icon).toBeFocused()
})
