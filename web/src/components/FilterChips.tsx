import { ToggleChip } from '@/components/ui/toggle-chip'

export interface Chip<V extends string = string> {
  value: V
  label: string
  count: number
}

interface Props<V extends string> {
  label: string
  chips: Chip<V>[]
  value: V
  onChange: (v: V) => void
}

/** A row of toggle chips with counts. One is pressed: the one matching `value`. */
export function FilterChips<V extends string>({ label, chips, value, onChange }: Props<V>) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      {chips.map((c) => (
        <ToggleChip key={c.value || 'all'} pressed={value === c.value} className="gap-2" onClick={() => onChange(c.value)}>
          {c.label}
          <span className="min-w-[1.4em] bg-muted px-1 text-center text-xs font-medium text-muted-foreground tabular-nums">{c.count}</span>
        </ToggleChip>
      ))}
    </div>
  )
}
