import type { DropdownOption } from '@/components/ui/dropdown'
import type { Org, Owner } from '../api/types'
import { ownerName } from './owners'
import { useUrlState } from './useUrlState'

/** '' is everyone, 'none' is organisations without an owner, anything else is an owner's email. */
export type OwnerValue = string

/** Where the owner choice is kept per device, so it follows the person from page to page. */
export const OWNER_KEY = 'binder.owner'

/** The owner filter in the address, as ?owner=, and remembered per device. An owner in the address wins and becomes the
 * remembered one. Changing it replaces the entry, so Back leaves the page rather than stepping through filters. */
export function useOwnerFilter(): [OwnerValue, (v: OwnerValue) => void] {
  return useUrlState<OwnerValue>('owner', '', { remember: OWNER_KEY })
}

/** The organisations (or things belonging to one) that one owner choice stands for. */
export function byOwner<T extends Pick<Org, 'owner_email'>>(orgs: T[], value: OwnerValue): T[] {
  if (!value) return orgs
  if (value === 'none') return orgs.filter((o) => !o.owner_email)
  return orgs.filter((o) => o.owner_email === value)
}

/** The Handled by dropdown's options: Anyone, Me (when I handle any), every other person by name, Nobody (when any record has no one). */
export function ownerOptions(orgs: Org[], me: string, active?: OwnerValue, team: Owner[] = []): DropdownOption[] {
  const owners = new Set(orgs.map((o) => o.owner_email ?? 'none'))
  const others = Array.from(owners)
    .filter((k) => k !== 'none' && k !== me)
    .map((k) => ({ value: k, label: ownerName(team, k) }))
    .sort((a, b) => a.label.localeCompare(b.label))
  const options: DropdownOption[] = [
    { value: '', label: 'Anyone' },
    ...(owners.has(me) ? [{ value: me, label: 'Me' }] : []),
    ...others,
    ...(owners.has('none') ? [{ value: 'none', label: 'Nobody' }] : []),
  ]
  // An active person nobody matches (an old link) is still listed, so the filter shows.
  if (active && !options.some((o) => o.value === active)) options.push({ value: active, label: active === 'none' ? 'Nobody' : ownerName(team, active) })
  return options
}
