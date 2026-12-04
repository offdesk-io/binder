import { afterEach, expect, test } from 'vitest'
import { readReportWindow, reportWindowBucket, reportWindowStart, writeReportWindow } from './periods'

afterEach(() => localStorage.clear())

const thursday = new Date(2026, 11, 3, 15, 0)

test('this week starts on Monday, the others count back from today, and All has no start', () => {
  expect(reportWindowStart('week', thursday)).toBe('2026-11-30')
  expect(reportWindowStart('week', new Date(2026, 11, 6))).toBe('2026-11-30')
  expect(reportWindowStart('week', new Date(2026, 10, 30))).toBe('2026-11-30')
  expect(reportWindowStart('7', thursday)).toBe('2026-11-26')
  expect(reportWindowStart('30', thursday)).toBe('2026-11-03')
  expect(reportWindowStart('90', thursday)).toBe('2026-09-04')
  expect(reportWindowStart('all', thursday)).toBeUndefined()
})

test('buckets are days up to 15 days and weeks beyond', () => {
  expect((['week', '7', '15'] as const).map(reportWindowBucket)).toEqual(['day', 'day', 'day'])
  expect((['30', '60', '90', 'all'] as const).map(reportWindowBucket)).toEqual(['week', 'week', 'week', 'week'])
})

test('30 days is the default, and a choice is remembered', () => {
  expect(readReportWindow()).toBe('30')
  writeReportWindow('90')
  expect(readReportWindow()).toBe('90')
  localStorage.setItem('binder-report-window', 'nonsense')
  expect(readReportWindow()).toBe('30')
})
