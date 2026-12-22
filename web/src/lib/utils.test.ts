import { expect, test } from 'vitest'
import { cn } from './utils'

test('a later class of the same kind wins', () => {
  expect(cn('p-2', 'p-3')).toBe('p-3')
  expect(cn('rounded-lg', 'rounded-2xl')).toBe('rounded-2xl')
})

test('a size and a colour beside it are both kept', () => {
  expect(cn('text-sm', 'text-muted-foreground')).toBe('text-sm text-muted-foreground')
  expect(cn('text-xs', 'text-sm')).toBe('text-sm')
})
