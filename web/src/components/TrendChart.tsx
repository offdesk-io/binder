import { useId, useState } from 'react'
import { Panel, PanelContent, PanelHeader, PanelTitle } from '@/components/ui/panel'
import { ToggleChip } from '@/components/ui/toggle-chip'
import { cn } from '@/lib/utils'
import type { TrendBy } from '../api/types'
import { useIsPhone } from '../lib/useIsPhone'

export interface TrendSeries {
  name: string
  /** Which line colour draws the line, 1 to 10 (`--line-N` in index.css). The first series also gets the soft fill. */
  colour: number
  /** One count per bucket. */
  values: number[]
}

interface Props {
  title: string
  by: TrendBy
  /** The first day of each bucket, YYYY-MM-DD, oldest first. */
  buckets: string[]
  series: TrendSeries[]
  /** The number printed under each bucket. */
  under: number[]
}

const W = 400
const H = 150
const TOP = 10
const BASE = H - 6

const LINE = 'fill-none stroke-2 [stroke-linejoin:round] [vector-effect:non-scaling-stroke]'
const GRID = 'stroke-border stroke-1 [vector-effect:non-scaling-stroke]'
const stroke = (n: number) => ({ stroke: `var(--line-${n})` })

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayLabel = (iso: string) => SHORT.format(new Date(`${iso}T00:00:00Z`))

/** Which buckets get a label: all of them when they fit, else every nth counted back from the newest. */
export function labelled(n: number, fits: number): number[] {
  const every = Math.max(1, Math.ceil(n / fits))
  return Array.from({ length: n }, (_, i) => i).filter((i) => (n - 1 - i) % every === 0)
}

/** A line chart of counts per day or week, after Bench's weekly pace. Each line has its own chart colour, the same in the legend, which shows and hides lines. */
export function TrendChart({ title, by, buckets, series, under }: Props) {
  const [hidden, setHidden] = useState<string[]>([])
  const fade = useId()
  const phone = useIsPhone()
  const n = buckets.length
  const shown = series.filter((s) => !hidden.includes(s.name))
  const peak = Math.max(1, ...shown.flatMap((s) => s.values))
  const cx = (i: number) => (W / n) * (i + 0.5)
  const cy = (v: number) => BASE - (v / peak) * (BASE - TOP)
  const f = (x: number) => x.toFixed(1)
  const when = (i: number) => (by === 'week' ? `week of ${dayLabel(buckets[i])}` : dayLabel(buckets[i]))

  /* Both control points sit on the vertical midline between the two buckets they join,
     which keeps every curve between the two values it connects. */
  const curve = (v: number[]) => {
    let d = `M0,${f(cy(v[0]))}L${f(cx(0))},${f(cy(v[0]))}`
    for (let i = 1; i < n; i++) {
      const mx = f((cx(i - 1) + cx(i)) / 2)
      d += `C${mx},${f(cy(v[i - 1]))} ${mx},${f(cy(v[i]))} ${f(cx(i))},${f(cy(v[i]))}`
    }
    return `${d}L${W},${f(cy(v[n - 1]))}`
  }
  // The main line is drawn last, so it stays on top where lines meet.
  const drawn = [...shown].reverse()
  const ticks = labelled(n, phone ? 6 : 5)

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
      </PanelHeader>
      <PanelContent className="gap-2">
        <p className="m-0 text-xs text-muted-foreground">Top of chart: {peak}</p>
        <svg className="block h-auto w-full" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${title}, per ${by}`}>
          <defs>
            <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: `var(--line-${series[0]?.colour})`, stopOpacity: 0.22 }} />
              <stop offset="1" style={{ stopColor: `var(--line-${series[0]?.colour})`, stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {buckets.map((b, i) => <line key={b} className={GRID} x1={f(cx(i))} y1={TOP} x2={f(cx(i))} y2={BASE} />)}
          <line className={GRID} x1="0" y1={BASE} x2={W} y2={BASE} />
          {shown.filter((s) => s === series[0]).map((s) => (
            <path key={s.name} stroke="none" d={`${curve(s.values)}L${W},${BASE}L0,${BASE}Z`} fill={`url(#${fade})`} />
          ))}
          {drawn.map((s) => <path key={s.name} data-line={s.colour} className={LINE} style={stroke(s.colour)} d={curve(s.values)} />)}
          {drawn.map((s) => s.values.map((v, i) => {
            if (!v) return null
            const text = `${s.name}: ${v}, ${when(i)}`
            return (
              <g key={`${s.name}${buckets[i]}`}>
                <circle className="pointer-events-none" style={{ fill: `var(--line-${s.colour})` }} cx={f(cx(i))} cy={f(cy(v))} r="2.5" />
                <circle className="fill-transparent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring" cx={f(cx(i))} cy={f(cy(v))} r="8" tabIndex={0} role="img" aria-label={text}>
                  <title>{text}</title>
                </circle>
              </g>
            )
          }))}
        </svg>
        <div className="relative h-10">
          {ticks.map((i) => {
            const at = ((i + 0.5) / n) * 100
            return (
              <div
                key={buckets[i]}
                className={cn('absolute top-0 flex flex-col items-center text-xs whitespace-nowrap text-muted-foreground', i === n - 1 && 'font-semibold text-foreground')}
                style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}
              >
                <span>{dayLabel(buckets[i])}</span>
                <span>({under[i]})</span>
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {series.map((s) => (
            <ToggleChip
              key={s.name}
              pressed={!hidden.includes(s.name)}
              title="Show or hide this line"
              className={cn('gap-2 text-xs', hidden.includes(s.name) && 'opacity-60')}
              onClick={() => setHidden((h) => (h.includes(s.name) ? h.filter((x) => x !== s.name) : [...h, s.name]))}
            >
              <svg className="h-1.5 w-7" viewBox="0 0 28 6" aria-hidden="true"><line className={LINE} style={stroke(s.colour)} x1="2" y1="3" x2="26" y2="3" /></svg>
              {s.name} <strong className="font-semibold text-foreground">{s.values.reduce((a, b) => a + b, 0)}</strong>
            </ToggleChip>
          ))}
        </div>
      </PanelContent>
    </Panel>
  )
}
