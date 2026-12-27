import { expect, test } from 'vitest'
import { org } from '../test/fixtures'
import { cardsUnder, FOLDED_BY_DEFAULT, putBack, putBeside, putOrg, stages, undoMove, wonStage } from './pipeline'

test('stages follow the given order, and an empty stage still appears', () => {
  const out = stages([org({ id: 1, status: 'contacted' }), org({ id: 2, status: 'lead' })], ['lead', 'contacted', 'lost'], 'list')
  expect(out.map((s) => s.status)).toEqual(['lead', 'contacted', 'lost'])
  expect(out[2]).toEqual({ status: 'lost', orgs: [], total: 0 })
})

test('a status not in the list is left out', () => {
  const out = stages([org({ id: 1, status: 'won' })], ['lead'], 'list')
  expect(out).toEqual([{ status: 'lead', orgs: [], total: 0 }])
})

test('within a stage of the List: by due date, earliest first, then undated by name ignoring case, then last changed', () => {
  const late = org({ id: 1, name: 'Zed', next_step_due: '2026-11-20' })
  const early = org({ id: 2, name: 'Yak', next_step_due: '2026-11-01' })
  const bolt = org({ id: 3, name: 'bolt', next_step_due: null })
  const acme = org({ id: 4, name: 'Acme', next_step_due: null })
  const newer = org({ id: 5, name: 'Bolt', next_step_due: null, updated_at: '2026-12-01T10:00:00.000000+00:00' })
  const orgs = [bolt, late, acme, early, newer]
  expect(stages(orgs, ['lead'], 'list')[0]!.orgs.map((o) => o.name)).toEqual(['Yak', 'Zed', 'Acme', 'Bolt', 'bolt'])
  // The Board keeps the order given.
  expect(stages(orgs, ['lead'], 'board')[0]!.orgs).toEqual(orgs)
})

test('a stage totals its values, counting none as nothing', () => {
  const [lead] = stages(
    [org({ id: 1, value_estimate: 12000 }), org({ id: 2, value_estimate: 500 }), org({ id: 3, value_estimate: null })],
    ['lead'], 'board',
  )
  expect(lead.total).toBe(12500)
})

test('lost, parked, dropped and paused start folded', () => {
  expect([...FOLDED_BY_DEFAULT].sort()).toEqual(['dropped', 'lost', 'parked', 'paused'])
})

test('the Won stage keeps the order it is given and totals the values', () => {
  const out = wonStage([org({ id: 2, value_estimate: 100 }), org({ id: 1, value_estimate: 50 }), org({ id: 3 })])
  expect(out.status).toBe('won')
  expect(out.orgs.map((o) => o.id)).toEqual([2, 1, 3])
  expect(out.total).toBe(150)
})

/** Cards named by a letter: "abc" in Lead, and "X" in Contacted for a capital. */
const cards = (names: string) => [...names].map((name) => org({ id: name.charCodeAt(0), name, status: name < 'a' ? 'contacted' : 'lead' }))
const id = (name: string) => name.charCodeAt(0)
const names = (list: { name: string }[]) => list.map((o) => o.name).join('')

test('a saved record keeps its place, and one that is new to its stage goes on top', () => {
  const list = cards('abXc')
  const saved = { ...list[1]!, summary: 'New' }
  expect(putOrg(list, saved)).toEqual([list[0], saved, list[2], list[3]])
  expect(names(putOrg(list, { ...list[3]!, status: 'contacted' }))).toBe('cabX')
  expect(names(putOrg(list, cards('d')[0]!))).toBe('dabXc')
  expect(names(putOrg(undefined, list[0]!))).toBe('a')
})

test('a card goes above the one named, else under the other, else stays, and hidden cards keep their order', () => {
  const list = cards('abcXde')
  expect(names(putBeside(list, id('e'), { before: id('b'), after: id('a') }))).toBe('aebcXd')
  expect(names(putBeside(list, id('a'), { before: null, after: id('d') }))).toBe('bcXdae')
  // X is in another stage, and 9 is nowhere.
  expect(names(putBeside(list, id('a'), { before: id('X'), after: id('c') }))).toBe('bcaXde')
  expect(putBeside(list, id('a'), { before: id('X'), after: 9 })).toBe(list)
  expect(putBeside(list, 9, { before: id('a'), after: null })).toBe(list)
})

test('a card goes back above the first of those that were under it, or last', () => {
  const list = cards('abcXd')
  expect(cardsUnder(list, list[1]!)).toEqual([id('c'), id('d')])
  expect(names(putBack(cards('bacXd'), id('b'), [id('c'), id('d')]))).toBe('abcXd')
  expect(names(putBack(cards('baXd'), id('b'), [id('c'), id('d')]))).toBe('aXbd')
  expect(names(putBack(cards('baXd'), id('b'), []))).toBe('aXdb')
})

test('undoMove brings a won lead back only while the list holds the copy shown as won', () => {
  const was = org({ id: 1, kind: 'lead', status: 'contacted' })
  const shown = org({ id: 1, kind: 'client', status: 'active', won_at: 'now' })
  expect(undoMove([shown], was, shown, [])).toEqual([was])
  const changedSince = { ...shown, won_at: 'later' }
  expect(undoMove([changedSince], was, shown, [])).toEqual([changedSince])
  expect(undoMove([], was, shown, [])).toEqual([])
})

test('undoMove puts only the stage and the place back and keeps a newer copy of the rest', () => {
  const was = org({ id: 1, status: 'lead', next_step: null })
  const newer = org({ id: 1, status: 'contacted', next_step: 'Call', updated_at: 'later' })
  const [above, under] = [org({ id: 2, status: 'lead' }), org({ id: 3, status: 'lead' })]
  expect(undoMove([newer, above, under], was, { ...was, status: 'contacted' }, [3])).toEqual([above, { ...newer, status: 'lead' }, under])
})

test('undoMove leaves a record someone moved since, or that has left the list', () => {
  const was = org({ id: 1, status: 'lead' })
  const shown = { ...was, status: 'contacted' }
  const moved = org({ id: 1, status: 'parked' })
  expect(undoMove([moved], was, shown, [])).toEqual([moved])
  expect(undoMove([], was, shown, [])).toEqual([])
  expect(undoMove(undefined, was, shown, [])).toEqual([])
})
