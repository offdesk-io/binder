import * as React from 'react'
import * as SliderPrimitive from '@radix-ui/react-slider'
import { RiArrowDownSLine } from '@remixicon/react'
import { cn } from '@/lib/utils'

/* A fixed set of stops you drag to, click or arrow-key between: a rail with a tick at each stop, a fill up to the
 * handle, and the stops' names under it. It is Radix's Slider (the theme's Base UI
 * set has no slider yet) over the stop indexes, so the thumb is the role="slider", named by
 * `aria-label` and read out by the stop's name.
 *
 * A drag moves the handle without telling the caller; onChange fires once,
 * when the pointer lifts, or on each arrow, Home or End. `selectOnNarrow`
 * draws a native select beside it that takes its place at 640px and under.
 *
 * The thumb is centred on its stop (thumbAlignment="center"), and the first
 * and last are pulled in by --step-inset so the handle parked there does not
 * cover the rail's tip. Ticks and names sit on the plain fraction. */

interface Step<V extends string = string> {
  value: V
  label: string
  /** Colours the fill and the handle at this stop. Any CSS colour. */
  colour?: string
}

interface StepSliderProps<V extends string = string> {
  steps: Step<V>[]
  value: V
  onChange: (value: V) => void
  disabled?: boolean
  /** Draws a native select beside the slider, shown instead of it at 640px and under. */
  selectOnNarrow?: boolean
  /** Names the field for a screen reader: Kind, Status. */
  'aria-label': string
  className?: string
}

/** Where the fill ends: under the handle's centre, plus the cap that keeps its rounded tip hidden. */
const fillTo = (i: number, n: number) =>
  i === 0 ? '0%' : `calc(${i === n - 1 ? 'calc(100% - var(--step-inset))' : `${(i / (n - 1)) * 100}%`} + var(--step-cap))`
const tickAt = (i: number, n: number) => (n < 2 ? '50%' : `${(i / (n - 1)) * 100}%`)
/** From this many stops their names alternate between two rows. */
const STAGGER_FROM = 5
/** The most a stop's name may take without reaching its neighbour's in the same row: the gap to that neighbour, split
 * between a centred pair, or taken whole by an end name, which grows one way. In one row the neighbour is the next
 * stop; staggered, it is two stops along. */
const stopWidth = (i: number, n: number, staggered: boolean) => {
  if (n < 2) return '100%'
  const gap = (staggered ? 2 : 1) * (100 / (n - 1))
  return `${(i === 0 || i === n - 1 ? gap / 2 : gap).toFixed(3)}%`
}

function StepSlider<V extends string = string>({
  steps,
  value,
  onChange,
  disabled = false,
  selectOnNarrow = false,
  'aria-label': label,
  className,
}: StepSliderProps<V>) {
  const n = steps.length
  const found = steps.findIndex((s) => s.value === value)
  const committed = found < 0 ? 0 : found
  const [drag, setDrag] = React.useState<number | null>(null)
  const idx = drag ?? committed
  const colour = steps[idx]?.colour
  const staggered = n >= STAGGER_FROM
  const commit = (i: number) => { if (i !== committed) onChange(steps[i].value) }
  // The ends are pulled in so the handle parked there clears the rail's tip.
  const pull = n < 2 ? '' : idx === 0 ? 'translateX(var(--step-inset))' : idx === n - 1 ? 'translateX(calc(-1 * var(--step-inset)))' : ''

  const slider = (
    <div
      data-slot="step-slider"
      className={cn(
        'relative cursor-pointer touch-none px-[18px] pt-[14px] pb-1 select-none',
        disabled && 'pointer-events-none opacity-50',
        selectOnNarrow ? 'max-[641px]:hidden' : className,
      )}
    >
      <SliderPrimitive.Root
        value={[idx]}
        min={0}
        max={Math.max(n - 1, 0)}
        step={1}
        thumbAlignment="center"
        disabled={disabled}
        onValueChange={([i]) => setDrag(i)}
        onValueCommit={([i]) => { setDrag(null); commit(i) }}
        style={{ ['--step-color' as string]: colour }}
        className={cn(
          'relative flex h-1.5 items-center [--step-cap:5px] [--step-inset:10px]',
          drag === null && '*:has-[[role=slider]]:[transition:left_0.28s_cubic-bezier(0.34,1.56,0.64,1)]',
        )}
      >
        <SliderPrimitive.Track className="absolute inset-y-0 right-[calc(-1*var(--step-cap))] left-[calc(-1*var(--step-cap))] rounded-full bg-border" />
        <span
          data-slot="step-slider-fill"
          className="absolute top-0 left-[calc(-1*var(--step-cap))] h-full rounded-full bg-[var(--step-color,var(--muted-foreground))] [transition:width_0.28s_cubic-bezier(0.34,1.56,0.64,1),background-color_0.2s]"
          style={{ width: fillTo(idx, n) }}
        />
        {steps.map((s, i) => (
          <span
            key={s.value}
            data-slot="step-slider-tick"
            className="absolute top-1/2 h-1.5 w-1.5 rounded-[50%] border border-border bg-card [transform:translate(-50%,-50%)]"
            style={{ left: tickAt(i, n) }}
          />
        ))}
        <SliderPrimitive.Thumb
          aria-label={label}
          aria-valuetext={steps[idx]?.label}
          aria-disabled={disabled || undefined}
          className={cn(
            'block h-5 w-5 rounded-[50%] border-2 border-[var(--step-color,var(--muted-foreground))] bg-background shadow-sm',
            'outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
            drag === null ? '[transition:border-color_0.2s,transform_0.12s]' : '[transition:border-color_0.2s]',
          )}
          style={{ transform: `${pull} ${drag === null ? '' : 'scale(1.15)'}`.trim() || undefined }}
        />
      </SliderPrimitive.Root>
      {/* Names never break inside a word. With five or more stops they alternate between two rows, so each has the
       * room of two stops; one still too long for that is cut short with an ellipsis and keeps its name as a title. */}
      <div className={cn('relative mt-1.5 text-xs text-muted-foreground', staggered ? 'h-9' : 'h-7')}>
        {steps.map((s, i) => (
          <span
            key={s.value}
            data-slot="step-slider-stop"
            data-i={i}
            title={s.label}
            className={cn(
              'absolute rounded-md px-1 py-0.5 text-center leading-[1.3] [transform:translateX(-50%)] hover:bg-muted hover:text-foreground',
              'first:text-left first:[transform:translateX(0)] last:text-right last:[transform:translateX(-100%)]',
              staggered ? 'truncate' : '[overflow-wrap:normal] [word-break:keep-all]',
              staggered && i % 2 === 1 ? 'top-[1.15rem]' : 'top-0',
              i === idx && 'font-semibold text-foreground',
            )}
            style={{ left: tickAt(i, n), maxWidth: stopWidth(i, n, staggered) }}
            onClick={disabled ? undefined : () => commit(i)}
          >
            {s.label}
          </span>
        ))}
      </div>
    </div>
  )

  if (!selectOnNarrow) return slider
  return (
    <div data-slot="step-slider-pick" className={className}>
      {slider}
      {/* A native select, so a phone opens its own picker, drawn as the theme's Select trigger. */}
      <div className="relative hidden max-[641px]:block">
        <select
          className="h-8 w-full appearance-none rounded-2xl border border-transparent bg-input/50 pr-8 pl-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50"
          aria-label={label}
          disabled={disabled}
          value={committed}
          onChange={(e) => commit(Number(e.target.value))}
        >
          {steps.map((s, i) => <option key={s.value} value={i}>{s.label}</option>)}
        </select>
        <RiArrowDownSLine aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  )
}

export { StepSlider }
export type { Step, StepSliderProps }
