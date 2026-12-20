import * as React from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { cn } from '@/lib/utils'

/* One of a few views of the same thing, as Tenon's SegmentedControl drew it:
 * a sunken strip whose chosen segment is raised. It is Radix's Radio Group
 * rather than shadcn's Toggle Group, because it is a radiogroup as Tenon's
 * was: Tab lands on the chosen segment and the arrow keys move and choose,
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
      className={cn('inline-flex gap-0.5 rounded-md border border-border bg-sunken p-0.5', className)}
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
            'cursor-pointer rounded-sm [border:0] bg-transparent px-3 py-1 font-label text-[length:var(--tenon-text-label-size)] leading-[var(--tenon-text-label-line-height)] font-[number:var(--tenon-text-label-weight)] text-muted-foreground transition-[background-color,color] duration-[120ms] ease-[ease]',
            'not-disabled:hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:text-disabled-foreground',
            'data-[state=checked]:bg-card data-[state=checked]:text-foreground data-[state=checked]:shadow-raised',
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
