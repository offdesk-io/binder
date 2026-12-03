import { Alert, SegmentedControl } from '@tiagopedras/tenon'
import type { Trends as TrendsData } from '../api/types'
import { useSession } from '../app/session'
import { label } from '../lib/format'
import { REPORT_WINDOWS, type ReportWindow } from '../lib/periods'
import type { Loaded } from '../lib/useApi'
import { Loading } from './Loading'
import { TrendChart, type LineStyle } from './TrendChart'

const OPTIONS = REPORT_WINDOWS.map((w) => ({ value: w.id, label: <span title={w.label}>{w.short}</span> }))
const TYPE_STYLES: LineStyle[] = ['solid', 'dashed', 'dotted', 'dashdot']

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
    <section className="tn-stack" aria-label="Trends" data-testid="trends">
      <SegmentedControl className="tn-custom-periods" aria-label="Period" options={OPTIONS} value={period} onChange={onPeriod} />
      {trends.error ? (
        <Alert tone="error">{trends.error.message}</Alert>
      ) : !d ? (
        <Loading />
      ) : (
        <div className="tn-grid tn-custom-split">
          <TrendChart
            title="Leads into clients" by={d.by} buckets={d.buckets} under={d.leads.forward}
            series={[
              { name: 'Won', style: 'main', values: d.leads.won },
              { name: 'Any step forward', style: 'dashed', values: d.leads.forward },
            ]}
          />
          <TrendChart
            title="Referrers and partners" by={d.by} buckets={d.buckets}
            under={d.buckets.map((_, i) => d.introducers.referrer[i] + d.introducers.partner[i])}
            series={[
              { name: 'Referrers forward', style: 'main', values: d.introducers.referrer },
              { name: 'Partners forward', style: 'dashed', values: d.introducers.partner },
            ]}
          />
          <TrendChart
            title="Messages and touch points" by={d.by} buckets={d.buckets} under={d.interactions.total}
            series={[
              { name: 'Total', style: 'main', values: d.interactions.total },
              ...meta.interaction_types.map((t, i): { name: string; style: LineStyle; values: number[] } => ({
                name: label(t), style: TYPE_STYLES[i % TYPE_STYLES.length], values: d.interactions[t] ?? d.buckets.map(() => 0),
              })),
            ]}
          />
        </div>
      )}
    </section>
  )
}
