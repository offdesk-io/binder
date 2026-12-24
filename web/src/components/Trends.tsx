import { Alert, AlertDescription } from '@/components/ui/alert'
import { Panel, PanelContent, PanelHeader, PanelTitle } from '@/components/ui/panel'
import { SeriesToggles, TrendChart, type TrendHit, type TrendSeries } from '@tiagopedras/tenon/react'
import { useState } from 'react'
import type { TrendBy, Trends as TrendsData } from '../api/types'
import { useSession } from '../app/session'
import { label } from '../lib/format'
import type { Loaded } from '../lib/useApi'
import { useIsPhone } from '../lib/useIsPhone'
import { Loading } from './Loading'

/** The chart lines' colours (`--line-N` in index.css), in the order a chart draws them. */
const line = (n: number) => `var(--line-${n})`
/** The interaction types take the colours after the Total's, in the order of the vocabulary. */
const TYPE_COLOURS = [2, 3, 4, 5, 6, 7, 8, 9, 10]

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayLabel = (iso: string) => SHORT.format(new Date(`${iso}T00:00:00Z`))

interface TrendProps {
  title: string
  by: TrendBy
  /** The first day of each bucket, YYYY-MM-DD, oldest first. */
  buckets: string[]
  /** The first series also gets the soft fill. */
  series: TrendSeries[]
  /** The number printed under each bucket. */
  under: number[]
}

/** A panel with one chart of counts per day or week, and the legend that shows and hides its lines. */
function Trend({ title, by, buckets, series, under }: TrendProps) {
  const [hidden, setHidden] = useState<string[]>([])
  const phone = useIsPhone()
  const lines = series.map((s) => ({ ...s, hidden: hidden.includes(s.name) }))
  const peak = Math.max(1, ...lines.filter((s) => !s.hidden).flatMap((s) => s.values))
  const text = ({ series: s, value, point }: TrendHit) => `${s.name}: ${value}, ${by === 'week' ? 'week of ' : ''}${point.label}`
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
      </PanelHeader>
      <PanelContent className="gap-2">
        <p className="m-0 text-xs text-muted-foreground">Top of chart: {peak}</p>
        <TrendChart
          label={`${title}, per ${by}`}
          points={buckets.map((b) => ({ key: b, label: dayLabel(b) }))}
          series={lines}
          totals={under}
          maxLabels={phone ? 6 : 5}
          renderTip={(hits) => hits.map((h) => (
            <div key={h.series.name} className="flex items-center gap-1.5">
              <span className="size-2 flex-none rounded-full" style={{ backgroundColor: h.series.colour }} />
              {text(h)}
            </div>
          ))}
          hitProps={(h) => ({ 'aria-label': text(h) })}
        />
        <SeriesToggles
          series={lines}
          showTotals
          onToggle={(name) => setHidden((h) => (h.includes(name) ? h.filter((x) => x !== name) : [...h, name]))}
          chipProps={() => ({ title: 'Show or hide this line' })}
        />
      </PanelContent>
    </Panel>
  )
}

interface Props {
  trends: Pick<Loaded<TrendsData>, 'data' | 'error'>
}

/** The Overview's three charts, over the period picked at the top of the page. */
export function Trends({ trends }: Props) {
  const { meta } = useSession()
  const d = trends.data
  return (
    <section aria-label="Trends" data-testid="trends">
      {trends.error ? (
        <Alert variant="destructive"><AlertDescription>{trends.error.message}</AlertDescription></Alert>
      ) : !d ? (
        <Loading />
      ) : (
        <div data-sheet-row="" className="grid items-start gap-3 lg:grid-cols-3">
          <Trend
            title="Messages and touch points" by={d.by} buckets={d.buckets} under={d.interactions.total}
            series={[
              { name: 'Total', colour: line(1), values: d.interactions.total },
              ...meta.interaction_types.map((t, i): TrendSeries => ({
                name: label(t), colour: line(TYPE_COLOURS[i % TYPE_COLOURS.length]), values: d.interactions[t] ?? d.buckets.map(() => 0),
              })),
            ]}
          />
          <Trend
            title="Referrers and partners" by={d.by} buckets={d.buckets}
            under={d.buckets.map((_, i) => d.introducers.referrer[i] + d.introducers.partner[i])}
            series={[
              { name: 'Referrers forward', colour: line(1), values: d.introducers.referrer },
              { name: 'Partners forward', colour: line(2), values: d.introducers.partner },
            ]}
          />
          <Trend
            title="Leads into clients" by={d.by} buckets={d.buckets} under={d.leads.forward}
            series={[
              { name: 'Won', colour: line(1), values: d.leads.won },
              { name: 'Any step forward', colour: line(2), values: d.leads.forward },
            ]}
          />
        </div>
      )}
    </section>
  )
}
