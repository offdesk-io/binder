import * as React from 'react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/* A pick from a list, as Tenon's Dropdown drew it, on the Dropdown Menu: a
 * button showing the current choice with a chevron that turns when open,
 * and a menu of radio items under it, as wide as the button. Options with the
 * same `group` sit under one heading.
 *
 * It is a menu, not a Select, because the value can be '' (Anyone) and an
 * option can carry an avatar. Enter, Space, Down or Up opens it on the first
 * item, the arrows move round the list, Escape, Tab or a pick closes it and
 * puts focus back on the button, and a click outside closes it and still
 * lands.
 * It is not modal, so the page around it stays live, as Tenon's was. */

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
  const current = options.find((o) => o.value === value)

  let lastGroup: string | undefined
  return (
    <div data-slot="dropdown" className={cn('relative w-full', className)} {...rest}>
      <DropdownMenu open={open && !disabled} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger
          aria-label={label}
          disabled={disabled}
          // The menu opens on Up as well as Down, as Tenon's did.
          onKeyDown={(e) => { if (e.key === 'ArrowUp' && !open) { e.preventDefault(); setOpen(true) } }}
          className={cn(
            'box-border flex min-h-[33px] w-full cursor-pointer items-center gap-[7px] rounded-default border border-border bg-background px-[9px] py-[5px] text-left font-label text-[length:var(--tenon-text-label-size)] text-foreground',
            'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-default disabled:text-faint-foreground',
            "after:ml-auto after:text-[length:var(--tenon-text-label-size)] after:text-faint-foreground after:[transition:transform_120ms] after:content-['▾'] data-[state=open]:after:[transform:rotate(180deg)] disabled:after:content-none",
          )}
        >
          {current?.icon}
          <span>{current?.label ?? ''}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          loop
          // Tab shuts the menu and leaves focus on the button, where Radix alone would keep it in the menu.
          onKeyDown={(e) => { if (e.key === 'Tab') setOpen(false) }}
          className="w-(--radix-dropdown-menu-trigger-width)"
        >
          <DropdownMenuRadioGroup value={value} onValueChange={(v) => { if (v !== value) onChange(v as V) }}>
            {options.map((o) => {
              const heading = o.group !== undefined && o.group !== lastGroup ? o.group : null
              lastGroup = o.group
              return (
                <React.Fragment key={o.value}>
                  {heading && <DropdownMenuLabel>{heading}</DropdownMenuLabel>}
                  <DropdownMenuRadioItem value={o.value} data-value={o.value}>
                    {o.icon}
                    <span>{o.label}</span>
                  </DropdownMenuRadioItem>
                </React.Fragment>
              )
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export { Dropdown }
export type { DropdownOption, DropdownProps }
