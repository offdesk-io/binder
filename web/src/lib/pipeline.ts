import type { Org } from '../api/types'
import type { View } from './views'

export interface Stage {
  status: string
  orgs: Org[]
  /** The stage's value: the sum of its organisations' estimates, none counting as nothing. */
  total: number
}

/** Due date first (an ISO day sorts as text, so overdue comes first), then the undated ones, each by name. */
function byDueThenName(a: Org, b: Org): number {
  if (a.next_step_due && b.next_step_due && a.next_step_due !== b.next_step_due) return a.next_step_due < b.next_step_due ? -1 : 1
  if (!!a.next_step_due !== !!b.next_step_due) return a.next_step_due ? -1 : 1
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0)
}

/** Open leads by stage, in the given order. In the List each stage's rows run by next-step due date (overdue first), then
 * undated by name, then last changed. On the Board they keep the order they come in, which is the one people gave them.
 * An organisation whose status is not in the list is left out. */
export function stages(orgs: Org[], statuses: string[], view: View): Stage[] {
  return statuses.map((status) => {
    const mine = orgs.filter((o) => o.status === status)
    if (view === 'list') mine.sort(byDueThenName)
    return { status, orgs: mine, total: mine.reduce((sum, o) => sum + (o.value_estimate ?? 0), 0) }
  })
}

/** A stage that starts folded the first time, and sits muted on the Board: one that is closed for good, parked, dropped or
 * paused. */
export const FOLDED_BY_DEFAULT = new Set(['lost', 'parked', 'dropped', 'paused'])

/** The Won stage at the end of the Leads Board: every client that was ever won, in the order given (newest first). */
export function wonStage(clients: Org[]): Stage {
  return { status: 'won', orgs: clients, total: clients.reduce((sum, o) => sum + (o.value_estimate ?? 0), 0) }
}

const sameStage = (a: Org, b: Org) => a.kind === b.kind && a.status === b.status

/** A saved record replaces its old copy: in the same place, or on top when it is new to its stage, as the server has it. */
export function putOrg(list: Org[] | undefined, org: Org): Org[] {
  const all = list ?? []
  if (all.some((o) => o.id === org.id && sameStage(o, org))) return all.map((o) => (o.id === org.id ? org : o))
  return [org, ...all.filter((o) => o.id !== org.id)]
}

/** The cards one was put down between, by id: the one just under it, and the one just above. */
export interface Spot { before: number | null; after: number | null }

/** Puts a card already in the list just above `before`, or just under `after` when that one is not in its stage. With
 * neither there it stays. The server does the same (repo/orgs.py, _put_beside). */
export function putBeside(list: Org[], id: number, { before, after }: Spot): Org[] {
  const org = list.find((o) => o.id === id)
  if (!org) return list
  const rest = list.filter((o) => o.id !== id)
  const at = (other: number | null) => rest.findIndex((o) => o.id === other && sameStage(o, org))
  const [above, under] = [at(before), at(after)]
  if (above < 0 && under < 0) return list
  const index = above >= 0 ? above : under + 1
  return [...rest.slice(0, index), org, ...rest.slice(index)]
}

/** The ids of the cards under one in its stage, from the nearest. */
export function cardsUnder(list: Org[], org: Org): number[] {
  const stage = list.filter((o) => sameStage(o, org)).map((o) => o.id)
  return stage.slice(stage.indexOf(org.id) + 1)
}

/** Puts a card back above the first of those that were under it and still are in its stage, or last with none left. */
export function putBack(list: Org[], id: number, under: number[]): Org[] {
  const org = list.find((o) => o.id === id)
  if (!org) return list
  const before = under.find((u) => list.some((o) => o.id === u && sameStage(o, org)))
  return before === undefined ? [...list.filter((o) => o.id !== id), org] : putBeside(list, id, { before, after: null })
}

/** Take back a move that failed to save, if the list still holds the copy that was shown. That copy keeps whatever else
 * changed meanwhile (a drawer save, say): only the stage and the place go back. A lead shown as won comes back as it was. A
 * record someone moved since, or no longer in the list, is left alone. */
export function undoMove(list: Org[] | undefined, was: Org, shown: Org, under: number[]): Org[] {
  const all = list ?? []
  const now = all.find((o) => o.id === was.id)
  if (!now || !sameStage(now, shown) || now.won_at !== shown.won_at) return all
  const back = sameStage({ ...now, status: was.status }, was) ? { ...now, status: was.status } : was
  return putBack(all.map((o) => (o.id === was.id ? back : o)), was.id, under)
}
