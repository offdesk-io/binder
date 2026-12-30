import { expect, test } from 'vitest'
import html from '../../index.html?raw'
import main from '../main.tsx?raw'

test('the viewport tag blocks pinch and double-tap zoom, with the same words Bench uses', () => {
  const tag = html.match(/<meta name="viewport" content="([^"]+)"\s*\/>/)![1]
  expect(tag).toBe('width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover')
})

test('no gesturestart script blocks pinch on iOS', () => {
  expect(main).not.toContain('gesturestart')
})
