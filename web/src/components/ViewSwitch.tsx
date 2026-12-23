import { RiLayoutColumnLine, RiListUnordered } from '@remixicon/react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { View } from '../lib/views'

/** The List | Board switch at the start of the filter bar, on Leads and Partners. */
export function ViewSwitch({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  return (
    <SegmentedControl aria-label="View" variant="outline" value={value} onChange={onChange}
      options={[
        { value: 'list', label: <><RiListUnordered aria-hidden="true" />List</> },
        { value: 'board', label: <><RiLayoutColumnLine aria-hidden="true" />Board</> },
      ]} />
  )
}
