import { ToneBadge } from '@/components/ui/tone-badge'
import { Panel, PanelAction, PanelContent, PanelCount, PanelHeader, PanelTitle } from '@/components/ui/panel'
import { ItemCard } from '@/components/ui/item-card'
import { Stat } from '@/components/ui/stat'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/endpoints'
import type { ActivityItem, Org, OrgAttention, PersonAttention } from '../api/types'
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
    <ItemCard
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
          {item.reasons.map((r) => <ToneBadge key={r} variant={REASON_TONE[r]}>{REASON_TEXT[r]}</ToneBadge>)}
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
  const [period, setPeriod] = useState<ReportWindow>(readReportWindow)
  const trends = useApi(() => api.trends(reportWindowBucket(period), reportWindowStart(period)), [period], { keep: true })
  const choosePeriod = (p: ReportWindow) => { writeReportWindow(p); setPeriod(p) }
  const drawer = useOrgDrawer()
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
        <Alert variant="destructive"><AlertDescription>{orgs.error.message}</AlertDescription></Alert>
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
        <Panel className={col}>
          <PanelHeader>
            <PanelTitle>Recent activity</PanelTitle>
          </PanelHeader>
          <PanelContent>
            {activity.error ? (
              <Alert variant="destructive"><AlertDescription>{activity.error.message}</AlertDescription></Alert>
            ) : !activity.data ? (
              <Loading />
            ) : activity.data.length === 0 ? (
              <EmptyNote>Nothing has happened yet.</EmptyNote>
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
          </PanelContent>
        </Panel>
        <Panel className={col}>
          <PanelHeader>
            <PanelTitle>Needs attention</PanelTitle>
            <PanelAction>{attention.data?.length != null && <PanelCount>{attention.data?.length}</PanelCount>}</PanelAction>
          </PanelHeader>
          <PanelContent>
            {attention.error ? (
              <Alert variant="destructive"><AlertDescription>{attention.error.message}</AlertDescription></Alert>
            ) : !attention.data ? (
              <Loading />
            ) : attention.data.length === 0 ? (
              <EmptyNote variant="boxed">Nothing needs you today.</EmptyNote>
            ) : (
              <>
                {orgItems?.map((a) => (
                  <OrgCard
                    key={a.org.id}
                    org={a.org}
                    onOpen={(o) => drawer.open(o.slug)}
                    footer={
                      <span className="tn-custom-chiprow">
                        {a.reasons.map((r) => <ToneBadge key={r} variant={REASON_TONE[r]}>{REASON_TEXT[r]}</ToneBadge>)}
                      </span>
                    }
                  />
                ))}
                {personItems?.map((a) => <QuietPerson key={`person${a.contact.id}`} item={a} />)}
              </>
            )}
          </PanelContent>
        </Panel>
        <Panel className={col}>
          <PanelHeader>
            <PanelTitle>Next steps</PanelTitle>
          </PanelHeader>
          <PanelContent>
            {steps.error ? (
              <Alert variant="destructive"><AlertDescription>{steps.error.message}</AlertDescription></Alert>
            ) : !steps.data ? (
              <Loading />
            ) : steps.data.length === 0 ? (
              <EmptyNote>No steps planned.</EmptyNote>
            ) : (
              <ul className="tn-custom-rows">
                {steps.data.map((st) => (
                  <li key={st.id}>
                    <p className="tenon-body tn-custom-steps-line">
                      {st.due ? <DueDate due={st.due} /> : <span className="tn-custom-faint">No date</span>}
                      {st.start_time && <span className="tenon-caption">{st.start_time}</span>}
                      <Link to={`/o/${st.org_slug}`} onClick={(e) => openInPlace(e, () => drawer.open(st.org_slug))}>{st.org_name}</Link>
                    </p>
                    {st.text && <p className="tenon-caption tn-custom-faint">{st.text}</p>}
                  </li>
                ))}
              </ul>
            )}
          </PanelContent>
        </Panel>
        {messages.error ? (
          <Panel className={quarter}>
            <PanelHeader>
              <PanelTitle>Costs one message, already written</PanelTitle>
            </PanelHeader>
            <PanelContent>
              <Alert variant="destructive"><AlertDescription>{messages.error.message}</AlertDescription></Alert>
            </PanelContent>
          </Panel>
        ) : hasMessages && (
          <Panel className={quarter}>
            <PanelHeader>
              <PanelTitle>Costs one message, already written</PanelTitle>
              <PanelAction><PanelCount>{msgs.length}</PanelCount></PanelAction>
            </PanelHeader>
            <PanelContent>
              <ul className="tn-custom-rows" aria-label="Suggested messages">
                {msgs.map((m) => (
                  <li key={m.id}><SuggestedMessage message={m} showOrg onChanged={() => { messages.reload(); activity.reload(); orgs.reload(); attention.reload() }} /></li>
                ))}
              </ul>
            </PanelContent>
          </Panel>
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
