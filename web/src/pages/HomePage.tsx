import { Alert, Card, Column, ColumnEmpty, Stat, Tag } from '@tiagopedras/tenon'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { ActivityItem, Org, OrgAttention, PersonAttention, UpcomingStep } from '../api/types'
import { useSession } from '../app/session'
import { ColourDot, DueDate } from '../components/ColourTag'
import { KindTag } from '../components/KindTag'
import { Loading } from '../components/Loading'
import { OrgCard } from '../components/OrgCard'
import { OrgDrawer } from '../components/OrgDrawer'
import { Star } from '../components/Star'
import { SuggestedMessage } from '../components/SuggestedMessage'
import { Trends } from '../components/Trends'
import { REASON_TONE, stageColour, typeColour } from '../lib/colour'
import { saveErrorText } from '../lib/forms'
import { ago, label, money, REASON_TEXT, statusLine } from '../lib/format'
import { ownerName } from '../lib/owners'
import { readReportWindow, reportWindowBucket, reportWindowStart, writeReportWindow, type ReportWindow } from '../lib/periods'
import { openInPlace } from '../lib/openInPlace'
import { useApi } from '../lib/useApi'
import { useOrgDrawer } from '../lib/useOrgDrawer'

function what(a: ActivityItem): string {
  if (a.kind === 'status') return statusLine(a.from_status, a.to_status ?? '')
  return `${label(a.type ?? '')}: ${a.summary ?? ''}`
}

/** A key person we have not logged with in 90 days: who they are and where, linking to their page. */
function QuietPerson({ item }: { item: PersonAttention }) {
  const p = item.contact
  return (
    <Card
      titleAs="h3"
      title={<span className="tn-custom-person-name"><Star /><Link to={`/c/${p.id}`}>{p.name}</Link></span>}
      summary={
        <span className="tn-custom-stage-line tn-custom-muted">
          {p.role && <span>{p.role}</span>}
          {p.referrer ? <KindTag kind="referrer" /> : <span>{p.org_name}</span>}
        </span>
      }
      footer={
        <span className="tn-custom-chiprow">
          {item.reasons.map((r) => <Tag key={r} tone={REASON_TONE[r]}>{REASON_TEXT[r]}</Tag>)}
        </span>
      }
    />
  )
}

/** The figures the stat strip counts, from the organisations and the attention list the page already loads. */
export function headline(orgs: Org[], openStatuses: string[], overdue: number, attention: number) {
  const open = orgs.filter((o) => o.kind === 'lead' && openStatuses.includes(o.status))
  const clients = orgs.filter((o) => o.kind === 'client')
  return {
    pipeline: open.reduce((sum, o) => sum + (o.value_estimate ?? 0), 0),
    openLeads: open.length,
    attention,
    overdue,
    active: clients.filter((o) => o.status === 'active').length,
    paused: clients.filter((o) => o.status === 'paused').length,
  }
}

export function HomePage() {
  const { meta } = useSession()
  const attention = useApi(api.attention, [])
  const activity = useApi(() => api.activity(30), [])
  const orgs = useApi(() => api.orgs(), [])
  const steps = useApi(() => api.upcomingSteps(10), [])
  const messages = useApi(() => api.suggestions(), [])
  const [ticking, setTicking] = useState(false)
  const [tickError, setTickError] = useState<string>()
  const [period, setPeriod] = useState<ReportWindow>(readReportWindow)
  const trends = useApi(() => api.trends(reportWindowBucket(period), reportWindowStart(period)), [period], { keep: true })
  const choosePeriod = (p: ReportWindow) => { writeReportWindow(p); setPeriod(p) }
  const drawer = useOrgDrawer()

  /** Ticks a step done where it is listed. A tick logs it and may change the record's next step, so the figures, the
   * attention list and the activity load again; a 409 means the step changed since it was listed, and the reload shows it. */
  async function tick(st: UpcomingStep) {
    if (ticking) return
    setTicking(true)
    setTickError(undefined)
    try {
      await api.stepDone(st.id, { updated_at: st.updated_at })
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) setTickError(saveErrorText(e))
    } finally {
      setTicking(false)
      attention.reload(); orgs.reload(); activity.reload(); steps.reload(); trends.reload()
    }
  }
  const orgItems = attention.data?.filter((a): a is OrgAttention => 'org' in a)
  const personItems = attention.data?.filter((a): a is PersonAttention => 'contact' in a)
  const overdue = orgItems?.filter((a) => a.reasons.includes('overdue')).length ?? 0
  const msgs = messages.data ?? []
  const hasMessages = !!messages.error || msgs.length > 0
  const col = hasMessages ? 'tn-custom-col-quarter' : 'tn-col-4'
  const quarter = 'tn-custom-col-quarter'
  const figures = orgs.data && attention.data ? headline(orgs.data, meta.open_lead_statuses, overdue, attention.data.length) : undefined
  return (
    <div className="tn-stack">
      <h1 className="tn-custom-sr-only">Home</h1>
      {orgs.error ? (
        <Alert tone="error">{orgs.error.message}</Alert>
      ) : !figures ? (
        <Loading />
      ) : (
        <section className="tn-custom-figures" data-testid="figures" aria-label="Figures">
          <Stat eyebrow="Open pipeline" value={money(figures.pipeline)} caption={`${figures.openLeads} open leads`} />
          <Stat
            eyebrow="Needs attention"
            value={String(figures.attention)}
            caption={`${figures.overdue} with a missed next step`}
          />
          <Stat eyebrow="Active clients" value={String(figures.active)} caption={`${figures.paused} paused`} />
        </section>
      )}
      <Trends trends={trends} period={period} onPeriod={choosePeriod} />
      <div className="tn-grid tn-custom-split">
        <Column className={col} titleAs="h2" title="Recent activity">
          {activity.error ? (
            <Alert tone="error">{activity.error.message}</Alert>
          ) : !activity.data ? (
            <Loading />
          ) : activity.data.length === 0 ? (
            <ColumnEmpty>Nothing has happened yet.</ColumnEmpty>
          ) : (
            <ul className="tn-custom-rows">
              {activity.data.map((a) => (
                <li key={`${a.kind}${a.id}`}>
                  <p className="tenon-body">
                    <ColourDot colour={a.kind === 'status' ? stageColour(a.to_status ?? '') : typeColour(a.type ?? '')} />{' '}
                    <Link to={`/o/${a.org_slug}${a.kind === 'interaction' ? `#i-${a.id}` : ''}`}>{a.org_name}</Link>
                    <span className="tn-custom-faint" aria-hidden="true"> · </span>
                    <span>{what(a)}</span>
                  </p>
                  <div className="tenon-caption tn-custom-faint">{ownerName(meta.owners, a.by_email)} · {ago(a.at)}</div>
                </li>
              ))}
            </ul>
          )}
        </Column>
        <Column className={col} titleAs="h2" title="Needs attention" count={attention.data?.length}>
          {attention.error ? (
            <Alert tone="error">{attention.error.message}</Alert>
          ) : !attention.data ? (
            <Loading />
          ) : attention.data.length === 0 ? (
            <ColumnEmpty boxed>Nothing needs you today.</ColumnEmpty>
          ) : (
            <>
              {orgItems?.map((a) => (
                <OrgCard
                  key={a.org.id}
                  org={a.org}
                  onOpen={(o) => drawer.open(o.slug)}
                  footer={
                    <span className="tn-custom-chiprow">
                      {a.reasons.map((r) => <Tag key={r} tone={REASON_TONE[r]}>{REASON_TEXT[r]}</Tag>)}
                    </span>
                  }
                />
              ))}
              {personItems?.map((a) => <QuietPerson key={`person${a.contact.id}`} item={a} />)}
            </>
          )}
        </Column>
        <Column className={col} titleAs="h2" title="Next steps">
          {steps.error ? (
            <Alert tone="error">{steps.error.message}</Alert>
          ) : !steps.data ? (
            <Loading />
          ) : steps.data.length === 0 ? (
            <ColumnEmpty>No steps planned.</ColumnEmpty>
          ) : (
            <>
              {tickError && <Alert tone="error">{tickError}</Alert>}
              <ul className="tn-custom-rows">
                {steps.data.map((st) => (
                  <li key={st.id} className="tn-custom-step">
                    <div className="tn-custom-step-lead">
                      <input type="checkbox" className="tn-custom-event-check" checked={false} disabled={ticking || !st.text.trim()}
                        aria-label={`Mark done: ${st.text || 'step'}`} onChange={() => void tick(st)} />
                    </div>
                    <div className="tn-custom-entry">
                      <p className="tenon-body tn-custom-steps-line">
                        {st.due ? <DueDate due={st.due} /> : <span className="tn-custom-faint">No date</span>}
                        {st.start_time && <span className="tenon-caption">{st.start_time}</span>}
                        <Link to={`/o/${st.org_slug}`} onClick={(e) => openInPlace(e, () => drawer.open(st.org_slug))}>{st.org_name}</Link>
                      </p>
                      {st.text && <p className="tenon-caption tn-custom-faint">{st.text}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Column>
        {messages.error ? (
          <Column className={quarter} titleAs="h2" title="Costs one message, already written">
            <Alert tone="error">{messages.error.message}</Alert>
          </Column>
        ) : hasMessages && (
          <Column className={quarter} titleAs="h2" title="Costs one message, already written" count={msgs.length}>
            <ul className="tn-custom-rows" aria-label="Suggested messages">
              {msgs.map((m) => (
                <li key={m.id}><SuggestedMessage message={m} showOrg onChanged={() => { messages.reload(); activity.reload(); orgs.reload(); attention.reload() }} /></li>
              ))}
            </ul>
          </Column>
        )}
      </div>
      <OrgDrawer
        slug={drawer.slug}
        onClose={drawer.close}
        onChanged={() => { attention.reload(); orgs.reload(); activity.reload(); steps.reload(); trends.reload() }}
        onDeleted={() => { attention.reload(); orgs.reload(); steps.reload(); trends.reload() }}
      />
    </div>
  )
}
