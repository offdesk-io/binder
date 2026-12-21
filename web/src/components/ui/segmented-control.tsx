import * as React from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { cn } from '@/lib/utils'

/* One of a few views of the same thing, drawn as the theme's Tabs list: a
 * muted strip whose chosen segment is lifted. It is Radix's Radio Group
 * rather than a Toggle Group, because it is a radiogroup (the theme's Base UI
 * set has none yet): Tab lands on the chosen segment and the arrow keys move and choose,
 * round the ends, skipping a disabled one. The arrows are handled here, as
 * Tenon did: Radix chooses only if the key is still down once focus has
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
  /** A group of radios needs a name: View, Period. */
  'aria-label': string
}

function SegmentedControl<V extends string = string>({ options, value, onChange, className, ...rest }: SegmentedControlProps<V>) {
  const group = React.useRef<HTMLDivElement>(null)

  const move = (e: React.KeyboardEvent<HTMLButtonElement>, from: number) => {
    // Radix would move focus, not the choice, on these; Tenon left them alone.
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
      className={cn('inline-flex h-8 w-fit items-center rounded-2xl bg-muted p-[3px] text-muted-foreground', className)}
      {...rest}
    >
      {options.map((o, i) => (
        <RadioGroupPrimitive.Item
          key={o.value}
          onKeyDown={(e) => move(e, i)}
          value={o.value}
          disabled={o.disabled}
          data-value={o.value}
          className={cn(
            'inline-flex h-full cursor-pointer items-center justify-center rounded-2xl border border-transparent px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all outline-none',
            'not-disabled:hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-muted-foreground',
            'data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-sm dark:data-[state=checked]:border-input dark:data-[state=checked]:bg-input/30',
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
