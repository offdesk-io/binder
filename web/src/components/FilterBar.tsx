import { Dropdown, type DropdownOption } from '@/components/ui/dropdown'
import { Input } from '@/components/ui/input'
import { Button } from '@tiagopedras/tenon/react'
import { RiAddLine, RiSearchLine } from '@remixicon/react'
import type { ReactNode } from 'react'
import type { OwnerValue } from '../lib/ownerFilter'

interface Props {
  /** The page's own controls (view and kind switches, months, status and sort dropdowns), at the start of the bar. */
  left?: ReactNode
  /** A page control that sits with the right side, before the filter box. */
  endStart?: ReactNode
  find: string
  onFind: (text: string) => void
  /** What the filter box filters, plural: "organisations", "people". */
  noun: string
  /** No filter box to type in (a view with nothing to filter by text). */
  findDisabled?: boolean
  owner: { value: OwnerValue; onChange: (v: OwnerValue) => void; options: DropdownOption[]; disabled?: boolean }
  onAdd: () => void
  addDisabled?: boolean
  /** Why "Add new" is disabled, shown as its tooltip. */
  addTitle?: string
}

/** Every list page's filter bar. The page's own controls sit on the left; the right side is the same three things on
 * every page, in the same order: the filter box, Handled by, and "Add new". As in the approved look, the filter box and
 * Handled by follow the page's controls and Add new alone goes to the far end. */
export function FilterBar({ left, endStart, find, onFind, noun, findDisabled, owner, onAdd, addDisabled, addTitle }: Props) {
  return (
    <div data-slot="filterbar" className="flex flex-wrap items-center gap-2">
      {left && <div data-slot="filterbar-start" className="flex flex-wrap items-center gap-2 max-md:w-full">{left}</div>}
      {/* Its parts sit in the bar's own row, so on a narrow screen they wrap with the page's controls. */}
      <div data-slot="filterbar-end" className="contents">
        {endStart}
        <div className="relative min-w-40 flex-1 max-md:basis-full sm:max-w-64">
          <RiSearchLine aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="pl-8" aria-label={`Filter ${noun}`} placeholder={`Filter ${noun}`}
            value={find} onChange={(e) => onFind(e.target.value)} disabled={findDisabled} />
        </div>
        <Dropdown className="w-40 max-md:flex-1" aria-label="Handled by" value={owner.value} onChange={owner.onChange}
          options={owner.options} disabled={owner.disabled} />
        <Button data-page-add="" className="ml-auto" onClick={onAdd} disabled={addDisabled} title={addTitle}>
          <RiAddLine data-icon="inline-start" />
          Add new
        </Button>
      </div>
    </div>
  )
}
