import { expect, test } from 'vitest'
import { cn } from './utils'

test('a later class of the same kind wins', () => {
  expect(cn('p-2', 'p-3')).toBe('p-3')
  expect(cn('rounded-lg', 'rounded-default')).toBe('rounded-default')
})

test("Tenon's text styles are sizes, so a colour beside one keeps both", () => {
  expect(cn('text-body-sm', 'text-muted-foreground')).toBe('text-body-sm text-muted-foreground')
  expect(cn('text-label', 'text-body')).toBe('text-body')
})
