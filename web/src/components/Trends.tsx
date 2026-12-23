import { SegmentedControl } from '@/components/ui/segmented-control'
import { Alert, AlertDescription } from '@/components/ui/alert'
import type { Trends as TrendsData } from '../api/types'
import { useSession } from '../app/session'
import { label } from '../lib/format'
import { REPORT_WINDOWS, type ReportWindow } from '../lib/periods'
import type { Loaded } from '../lib/useApi'
import { Loading } from './Loading'
import { TrendChart, type TrendSeries } from './TrendChart'

const OPTIONS = REPORT_WINDOWS.map((w) => ({ value: w.id, label: <span title={w.label} data-figure={/\d/.test(w.short) ? '' : undefined}>{w.short}</span> }))
/** The interaction types take the chart colours after the Total's, in the order of the vocabulary. */
const TYPE_COLOURS = [2, 3, 4, 5, 6, 7, 8, 9, 10]

interface Props {
  trends: Loaded<TrendsData>
  period: ReportWindow
  onPeriod: (p: ReportWindow) => void
}

/** The Overview's three charts under one period picker. */
export function Trends({ trends, period, onPeriod }: Props) {
  const { meta } = useSession()
  const d = trends.data
  return (
    <section data-sheet-stack="" className="flex flex-col gap-3" aria-label="Trends" data-testid="trends">
      <SegmentedControl className="max-w-full flex-wrap self-start" aria-label="Period" options={OPTIONS} value={period} onChange={onPeriod} />
      {trends.error ? (
        <Alert variant="destructive"><AlertDescription>{trends.error.message}</AlertDescription></Alert>
      ) : !d ? (
        <Loading />
      ) : (
        <div data-sheet-row="" className="grid items-start gap-3 lg:grid-cols-3">
          <TrendChart
            title="Messages and touch points" by={d.by} buckets={d.buckets} under={d.interactions.total}
            series={[
              { name: 'Total', colour: 1, values: d.interactions.total },
              ...meta.interaction_types.map((t, i): TrendSeries => ({
                name: label(t), colour: TYPE_COLOURS[i % TYPE_COLOURS.length], values: d.interactions[t] ?? d.buckets.map(() => 0),
              })),
            ]}
          />
          <TrendChart
            title="Referrers and partners" by={d.by} buckets={d.buckets}
            under={d.buckets.map((_, i) => d.introducers.referrer[i] + d.introducers.partner[i])}
            series={[
              { name: 'Referrers forward', colour: 1, values: d.introducers.referrer },
              { name: 'Partners forward', colour: 2, values: d.introducers.partner },
            ]}
          />
          <TrendChart
            title="Leads into clients" by={d.by} buckets={d.buckets} under={d.leads.forward}
            series={[
              { name: 'Won', colour: 1, values: d.leads.won },
              { name: 'Any step forward', colour: 2, values: d.leads.forward },
            ]}
          />
        </div>
      )}
    </section>
  )
}
