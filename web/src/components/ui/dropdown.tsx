import * as React from 'react'
import { RiArrowDownSLine } from '@remixicon/react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/* A pick from a list, on the Dropdown Menu: a button showing the current
 * choice with a chevron that turns when open, and a menu of radio items under
 * it, as wide as the button. Options with the same `group` sit under one
 * heading.
 *
 * It is a menu, not a Select, because the value can be '' (Anyone) and an
 * option can carry an avatar. Enter, Space, Down or Up opens it on the first
 * item, the arrows move round the list, Escape, Tab or a pick closes it and
 * puts focus back on the button, and a click outside closes it and still
 * lands. It is not modal, so the page around it stays live. */

interface DropdownOption<V extends string = string> {
  value: V
  label: string
  /** Drawn before the label, in the button and in the list: an avatar, a dot. */
  icon?: React.ReactNode
  /** Options with the same group sit under one small heading. */
  group?: string
}

interface DropdownProps<V extends string = string> extends Omit<React.ComponentProps<'div'>, 'onChange'> {
  options: DropdownOption<V>[]
  value: V
  onChange: (value: V) => void
  disabled?: boolean
  /** Names the field for a screen reader: Handled by, Status. */
  'aria-label': string
}

function Dropdown<V extends string = string>({
  options,
  value,
  onChange,
  disabled = false,
  className,
  'aria-label': label,
  ...rest
}: DropdownProps<V>) {
  const [open, setOpen] = React.useState(false)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const current = options.find((o) => o.value === value)

  // Options in runs that share a group, each run under its heading.
  const runs: { group?: string; options: DropdownOption<V>[] }[] = []
  for (const o of options) {
    const last = runs[runs.length - 1]
    if (last && last.group === o.group) last.options.push(o)
    else runs.push({ group: o.group, options: [o] })
  }

  const item = (o: DropdownOption<V>) => (
    <DropdownMenuRadioItem key={o.value} value={o.value} data-value={o.value} closeOnClick>
      {o.icon}
      <span>{o.label}</span>
    </DropdownMenuRadioItem>
  )

  return (
    <div data-slot="dropdown" className={cn('relative w-full', className)} {...rest}>
      <DropdownMenu open={open && !disabled} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger
          ref={trigger}
          aria-label={label}
          disabled={disabled}
          // The menu opens on Up as well as Down.
          onKeyDown={(e) => { if (e.key === 'ArrowUp' && !open) { e.preventDefault(); setOpen(true) } }}
          className={cn(
            // The preview's Select trigger: a filled field with no border until focused.
            'group/dropdown flex h-8 w-full items-center gap-1.5 rounded-2xl border border-transparent bg-input/50 px-3 text-left text-sm whitespace-nowrap transition-[color,box-shadow] duration-200 outline-none',
            'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50',
          )}
        >
          {current?.icon}
          <span className="min-w-0 truncate">{current?.label ?? ''}</span>
          <RiArrowDownSLine
            aria-hidden="true"
            className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-data-[popup-open]/dropdown:rotate-180 group-disabled/dropdown:hidden"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          // Tab shuts the menu and leaves focus on the button.
          onKeyDown={(e) => { if (e.key === 'Tab') { e.preventDefault(); setOpen(false); trigger.current?.focus() } }}
          className="max-h-[min(var(--available-height),240px)]"
        >
          <DropdownMenuRadioGroup value={value} onValueChange={(v: V) => { if (v !== value) onChange(v) }}>
            {runs.map((run, i) =>
              run.group === undefined ? (
                <React.Fragment key={i}>{run.options.map(item)}</React.Fragment>
              ) : (
                <DropdownMenuGroup key={i}>
                  <DropdownMenuLabel>{run.group}</DropdownMenuLabel>
                  {run.options.map(item)}
                </DropdownMenuGroup>
              ),
            )}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export { Dropdown }
export type { DropdownOption, DropdownProps }
