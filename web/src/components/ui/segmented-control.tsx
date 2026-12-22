import * as React from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { cn } from '@/lib/utils'

/* One of a few views of the same thing, drawn as the theme's Tabs list: a
 * muted strip whose chosen segment is lifted. It is Radix's Radio Group
 * rather than a Toggle Group, because it is a radiogroup (the theme's Base UI
 * set has none yet): Tab lands on the chosen segment and the arrow keys move and choose,
 * round the ends, skipping a disabled one. The arrows are handled here, as
 * the old design system did: Radix chooses only if the key is still down once focus has
 * moved, which a quick press or a screen reader's key event misses. Inside a
 * form Radix adds a hidden radio input after each segment, aria-hidden and
 * out of the tab order. */

interface SegmentOption<V extends string = string> {
  value: V
  label: React.ReactNode
  disabled?: boolean
}

interface SegmentedControlProps<V extends string = string>
  extends Omit<React.ComponentProps<'div'>, 'onChange' | 'role' | 'defaultValue' | 'dir'> {
  options: SegmentOption<V>[]
  value: V
  onChange: (value: V) => void
  /** Lets the chosen segment be unpicked, by clicking it or pressing Space on it, for a choice that is optional. */
  onClear?: () => void
  /** A group of radios needs a name: View, Period. */
  'aria-label': string
  /** 'tabs' is the muted strip; 'outline' is a row of joined outlined buttons, the chosen one filled, for a view
   * switch at the start of a filter bar. */
  variant?: 'tabs' | 'outline'
}

function SegmentedControl<V extends string = string>({ options, value, onChange, onClear, variant = 'tabs', className, ...rest }: SegmentedControlProps<V>) {
  const group = React.useRef<HTMLDivElement>(null)

  const move = (e: React.KeyboardEvent<HTMLButtonElement>, from: number) => {
    // Radix would move focus, not the choice, on these; the earlier control left them alone.
    if (['Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) { e.preventDefault(); return }
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    // Handled, so Radix's own roving focus stands aside.
    e.preventDefault()
    for (let i = 1; i <= options.length; i++) {
      const at = (from + step * i + options.length * i) % options.length
      if (options[at].disabled) continue
      group.current?.querySelectorAll<HTMLButtonElement>('[role=radio]')[at]?.focus()
      if (options[at].value !== value) onChange(options[at].value)
      return
    }
  }

  return (
    <RadioGroupPrimitive.Root
      ref={group}
      data-slot="segmented-control"
      value={value}
      onValueChange={(v) => onChange(v as V)}
      data-variant={variant}
      className={cn(
        'inline-flex h-8 w-fit items-center',
        variant === 'tabs' ? 'rounded-2xl bg-muted p-[3px] text-muted-foreground' : 'rounded-2xl',
        className,
      )}
      {...rest}
    >
      {options.map((o, i) => (
        <RadioGroupPrimitive.Item
          key={o.value}
          onKeyDown={(e) => move(e, i)}
          onClick={() => { if (o.value === value) onClear?.() }}
          value={o.value}
          disabled={o.disabled}
          data-value={o.value}
          className={cn(
            'inline-flex h-full cursor-pointer items-center justify-center gap-1 text-sm font-medium whitespace-nowrap transition-all outline-none',
            'disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
            variant === 'tabs' && [
              'rounded-2xl border border-transparent px-2.5 text-foreground/60 not-disabled:hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:text-muted-foreground',
              'data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-sm dark:data-[state=checked]:border-input dark:data-[state=checked]:bg-input/30',
            ],
            // The preview's outline toggle group with no spacing: one border round the row, a rule between items.
            variant === 'outline' && [
              'border border-l-0 border-input bg-transparent px-2 text-foreground first:rounded-l-2xl first:border-l last:rounded-r-2xl',
              'not-disabled:hover:bg-muted focus-visible:z-10 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30',
              'data-[state=checked]:bg-muted',
            ],
          )}
        >
          {o.label}
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  )
}

export { SegmentedControl }
export type { SegmentOption, SegmentedControlProps }
