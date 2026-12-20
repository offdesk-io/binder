import { Dropdown, type DropdownOption } from '@/components/ui/dropdown'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import type { ReactNode } from 'react'
import type { OwnerValue } from '../lib/ownerFilter'

interface Props {
  /** The page's own controls (view and kind switches, months, status and sort dropdowns), at the start of the bar. */
  left?: ReactNode
  find: string
  onFind: (text: string) => void
  /** What the filter box filters, plural: "organisations", "people". */
  noun: string
  /** No filter box to type in (a view with nothing to filter by text). */
  findDisabled?: boolean
  owner: { value: OwnerValue; onChange: (v: OwnerValue) => void; options: DropdownOption[]; disabled?: boolean }
  onAdd: () => void
  addDisabled?: boolean
  /** Why "+ Add new" is disabled, shown as its tooltip. */
  addTitle?: string
}

/** Every list page's filter bar. The page's own controls sit on the left; the right side is the same three things on
 * every page, in the same order: the filter box, Handled by, and "+ Add new". */
export function FilterBar({ left, find, onFind, noun, findDisabled, owner, onAdd, addDisabled, addTitle }: Props) {
  return (
    <div className="tn-custom-filterbar">
      {left && <div className="tn-custom-filterbar-start">{left}</div>}
      <div className="tn-custom-filterbar-end">
        <Input type="search" className="w-[200px] max-w-full min-h-0 rounded-default px-2.5 py-1.5 text-sm leading-relaxed max-md:w-full max-md:flex-[1_1_100%]" aria-label={`Filter ${noun}`} placeholder={`Filter ${noun}…`}
          value={find} onChange={(e) => onFind(e.target.value)} disabled={findDisabled} />
        <Dropdown className="w-auto min-w-[9rem] max-md:flex-1" aria-label="Handled by" value={owner.value} onChange={owner.onChange}
          options={owner.options} disabled={owner.disabled} />
        <Button size="sm" variant="secondary" onClick={onAdd} disabled={addDisabled} title={addTitle}>+ Add new</Button>
      </div>
    </div>
  )
}
