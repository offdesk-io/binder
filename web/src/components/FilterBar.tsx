import { Dropdown, type DropdownOption } from '@/components/ui/dropdown'
import { Button, FilterBar as Bar, SearchField } from '@tiagopedras/tenon/react'
import { RiAddLine } from '@remixicon/react'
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

/** Every list page's filter bar, on Tenon's. The page's own controls sit on the left; the right side is the same three
 * things on every page, in the same order: the filter box, Handled by, and "Add new". As in the approved look, the filter
 * box and Handled by follow the page's controls and Add new alone goes to the far end. */
export function FilterBar({ left, endStart, find, onFind, noun, findDisabled, owner, onAdd, addDisabled, addTitle }: Props) {
  return (
    <Bar
      start={left}
      search={<>
        {endStart}
        <SearchField aria-label={`Filter ${noun}`} placeholder={`Filter ${noun}`}
          value={find} onChange={(e) => onFind(e.target.value)} disabled={findDisabled} />
      </>}
      controls={
        <Dropdown className="w-40 max-md:flex-1" aria-label="Handled by" value={owner.value} onChange={owner.onChange}
          options={owner.options} disabled={owner.disabled} />
      }
      action={
        <Button data-page-add="" onClick={onAdd} disabled={addDisabled} title={addTitle}>
          <RiAddLine data-icon="inline-start" />
          Add new
        </Button>
      }
    />
  )
}
