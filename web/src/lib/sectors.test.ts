import { expect, test } from 'vitest'
import { SESSION } from '../test/render'
import { SECTOR_LABEL, sectorLabel } from './sectors'

test('the seven sectors have their names, and an older value shows as typed', () => {
  expect(Object.values(SECTOR_LABEL)).toEqual([
    'Manufacturing', 'Consulting', 'Technology', 'Retail and e-commerce', 'Healthcare', 'Construction and installations', 'Finance',
  ])
  expect(sectorLabel('retail_ecommerce')).toBe('Retail and e-commerce')
  expect(sectorLabel('finance')).toBe('Finance')
  expect(sectorLabel('Fintech')).toBe('Fintech')
  expect(sectorLabel(null)).toBe('')
})

test('every sector the server lists has a name', () => {
  expect(Object.keys(SECTOR_LABEL).sort()).toEqual([...SESSION.meta.sectors].sort())
})
