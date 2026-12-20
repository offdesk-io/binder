import * as React from 'react'
import { cn } from '@/lib/utils'

/* A small filter button that is either applied or not, as Tenon's ToggleChip
 * drew it. `pressed` sets aria-pressed; a pressed chip takes the warning tint. */

function ToggleChip({
  pressed,
  className,
  type = 'button',
  ...props
}: Omit<React.ComponentProps<'button'>, 'aria-pressed'> & {
  /** Whether the filter it stands for is applied. */
  pressed: boolean
}) {
  return (
    <button
      data-slot="toggle-chip"
      type={type}
      aria-pressed={pressed}
      className={cn(
        'cursor-pointer rounded-default border border-border bg-card px-3 py-1 font-label text-[length:var(--tenon-text-label-size)] leading-[var(--tenon-text-label-line-height)] font-[number:var(--tenon-text-label-weight)] whitespace-nowrap text-muted-foreground hover:border-faint-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
        pressed && 'border-[color-mix(in_srgb,var(--tenon-text-warning)_40%,transparent)] bg-warning-subtle text-warning-text',
        className,
      )}
      {...props}
    />
  )
}

export { ToggleChip }
