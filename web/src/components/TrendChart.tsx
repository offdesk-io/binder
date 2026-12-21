import { useId, useState } from 'react'
import { Panel, PanelContent, PanelHeader, PanelTitle } from '@/components/ui/panel'
import type { TrendBy } from '../api/types'
import { useIsPhone } from '../lib/useIsPhone'

export interface TrendSeries {
  name: string
  /** Which Tenon chart colour draws the line, 1 to 10 (`--tenon-chart-N`). The first series also gets the soft fill. */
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
    <Panel className="tn-col-4">
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
      </PanelHeader>
      <PanelContent>
        <div className="tn-custom-trend">
          <p className="tenon-caption tn-custom-faint tn-custom-trend-peak">Top of chart: {peak}</p>
          <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${title}, per ${by}`}>
            <defs>
              <linearGradient id={fade} className={`tn-custom-chart-${series[0]?.colour}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity=".22" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            {buckets.map((b, i) => <line key={b} className="tn-custom-trend-grid" x1={f(cx(i))} y1={TOP} x2={f(cx(i))} y2={BASE} />)}
            <line className="tn-custom-trend-grid" x1="0" y1={BASE} x2={W} y2={BASE} />
            {shown.filter((s) => s === series[0]).map((s) => (
              <path key={s.name} className="tn-custom-fill" d={`${curve(s.values)}L${W},${BASE}L0,${BASE}Z`} fill={`url(#${fade})`} />
            ))}
            {drawn.map((s) => <path key={s.name} className={`tn-custom-line tn-custom-chart-${s.colour}`} d={curve(s.values)} />)}
            {drawn.map((s) => s.values.map((v, i) => {
              if (!v) return null
              const text = `${s.name}: ${v}, ${when(i)}`
              return (
                <g key={`${s.name}${buckets[i]}`}>
                  <circle className={`tn-custom-trend-dot tn-custom-chart-${s.colour}`} cx={f(cx(i))} cy={f(cy(v))} r="2.5" />
                  <circle className="tn-custom-trend-point" cx={f(cx(i))} cy={f(cy(v))} r="8" tabIndex={0} role="img" aria-label={text}>
                    <title>{text}</title>
                  </circle>
                </g>
              )
            }))}
          </svg>
          <div className="tn-custom-trend-x">
            {ticks.map((i) => {
              const at = ((i + 0.5) / n) * 100
              return (
                <div
                  key={buckets[i]}
                  className={i === n - 1 ? 'tn-custom-trend-tick tn-custom-trend-now' : 'tn-custom-trend-tick'}
                  style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}
                >
                  <span>{dayLabel(buckets[i])}</span>
                  <span>({under[i]})</span>
                </div>
              )
            })}
          </div>
          <div className="tn-custom-trend-key">
            {series.map((s) => (
              <button
                key={s.name}
                type="button"
                aria-pressed={!hidden.includes(s.name)}
                title="Show or hide this line"
                onClick={() => setHidden((h) => (h.includes(s.name) ? h.filter((x) => x !== s.name) : [...h, s.name]))}
              >
                <svg viewBox="0 0 28 6" aria-hidden="true"><line className={`tn-custom-line tn-custom-chart-${s.colour}`} x1="2" y1="3" x2="26" y2="3" /></svg>
                {s.name} <strong>{s.values.reduce((a, b) => a + b, 0)}</strong>
              </button>
            ))}
          </div>
        </div>
      </PanelContent>
    </Panel>
  )
}
