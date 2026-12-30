import { expect, test } from '@playwright/test'

test('the page links a manifest whose icons exist', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(href).toBe('/manifest.webmanifest')
  const manifest = await (await request.get(href!)).json()
  expect(manifest).toMatchObject({ name: 'Binder', start_url: './', display: 'standalone' })
  for (const icon of manifest.icons) {
    // Manifest URLs are relative to the manifest, so they work under any base path.
    const r = await request.get(new URL(icon.src, new URL(href!, page.url())).toString())
    expect(r.ok(), icon.src).toBeTruthy()
  }
})

test('the viewport tag blocks zoom and the body takes touch-action manipulation', async ({ page }) => {
  await page.goto('/')
  // The same words Bench's tag uses, so the two apps zoom the same way.
  expect(await page.locator('meta[name="viewport"]').getAttribute('content'))
    .toBe('width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover')
  // The double-tap zoom is stopped by the body's own rule.
  expect(await page.evaluate(() => getComputedStyle(document.body).touchAction)).toBe('manipulation')
})
