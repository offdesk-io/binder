import { Checkbox } from '@/components/ui/checkbox'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Panel, PanelAction, PanelContent, PanelCount, PanelHeader, PanelTitle } from '@/components/ui/panel'
import { ItemCard } from '@/components/ui/item-card'
import { Rows } from '@/components/ui/rows'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { cn } from '@/lib/utils'
import { Stat } from '@tiagopedras/tenon/react'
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
import { useShowAll } from '../components/ShowAll'
import { REASON_TONE, stageColour, typeColour } from '../lib/colour'
import { saveErrorText } from '../lib/forms'
import { ago, money, REASON_TEXT, statusLine, typeWords } from '../lib/format'
import { ownerName } from '../lib/owners'
import { readReportWindow, REPORT_WINDOWS, reportWindowBucket, reportWindowStart, writeReportWindow, type ReportWindow } from '../lib/periods'
import { openInPlace } from '../lib/openInPlace'
import { LINK } from '../lib/classes'
import { useApi } from '../lib/useApi'
import { useOrgDrawer } from '../lib/useOrgDrawer'

/** The rows Recent activity shows before "Show all" in the OFFDESK themes. */
const ACTIVITY_SHORT = 10

const PERIODS = REPORT_WINDOWS.map((w) => ({ value: w.id, label: <span title={w.label} data-figure={/\d/.test(w.short) ? '' : undefined}>{w.short}</span> }))

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

function what(a: ActivityItem): string {
  if (a.kind === 'status') return statusLine(a.from_status, a.to_status ?? '')
  return `${typeWords(a.type ?? '', a.channel)}: ${a.summary ?? ''}`
}

/** A key person we have not logged with in 90 days: who they are and where, linking to their page. */
function QuietPerson({ item }: { item: PersonAttention }) {
  const p = item.contact
  return (
    <ItemCard
      titleAs="h3"
      title={<span className="inline-flex items-baseline gap-1"><Star /><Link to={`/c/${p.id}`} className={LINK}>{p.name}</Link></span>}
      summary={
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {p.role && <span>{p.role}</span>}
          {p.referrer ? <KindTag kind="referrer" /> : <span>{p.org_name}</span>}
        </span>
      }
      footer={
        <span className="flex flex-wrap items-center gap-1">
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
  const [ticking, setTicking] = useState(false)
  const [tickError, setTickError] = useState<string>()
  const [period, setPeriod] = useState<ReportWindow>(readReportWindow)
  // The numbers carry the period they were asked for: the last ones stay on screen, under their own caption, until the next land.
  const trends = useApi(() => api.trends(reportWindowBucket(period), reportWindowStart(period)).then((d) => ({ ...d, period })), [period], { keep: true })
  const choosePeriod = (p: ReportWindow) => { writeReportWindow(p); setPeriod(p) }
  const drawer = useOrgDrawer()
  const recent = useShowAll(activity.data?.length ?? 0, ACTIVITY_SHORT)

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
  const figures = orgs.data && attention.data ? headline(orgs.data, meta.open_lead_statuses, overdue, attention.data.length) : undefined
  // The timeframe's figures and today's load and fail apart. A tile with no figure shows "…" while loading and "–" after
  // a failure, so the six keep their places.
  const nowError = orgs.error ?? attention.error
  const nowBlank = nowError ? '–' : '…'
  const moved = trends.error ? undefined : trends.data
  const movedBlank = trends.error ? '–' : '…'
  const shown = moved?.period ?? period
  const span = shown === 'all' ? 'All time' : REPORT_WINDOWS.find((w) => w.id === shown)!.label
  return (
    <div className="flex flex-col gap-3">
      <div data-slot="filterbar" className="flex flex-wrap items-center gap-2">
        <div data-slot="filterbar-start" className="flex flex-wrap items-center gap-2 max-md:w-full">
          <SegmentedControl className="max-w-full flex-wrap" aria-label="Period" options={PERIODS} value={period} onChange={choosePeriod} />
        </div>
      </div>
      <div data-sheet="" data-sheet-stack="" className="flex flex-col gap-4">
        <h1 className="sr-only">Home</h1>
        {orgs.error && <Alert variant="destructive"><AlertDescription>{orgs.error.message}</AlertDescription></Alert>}
        <section data-sheet-row="" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" data-testid="figures" aria-label="Figures">
          <Stat eyebrow="Touch points" value={moved ? String(sum(moved.interactions.total)) : movedBlank} caption={span} />
          <Stat eyebrow="Steps forward" value={moved ? String(sum(moved.leads.forward)) : movedBlank} caption={span} />
          <Stat eyebrow="Leads won" value={moved ? String(sum(moved.leads.won)) : movedBlank} caption={span} />
          <Stat eyebrow="Open pipeline now" value={figures ? money(figures.pipeline) : nowBlank} caption={figures && `${figures.openLeads} open leads`} />
          <Stat eyebrow="Needs attention now" value={figures ? String(figures.attention) : nowBlank} caption={figures && `${figures.overdue} with a missed next step`} />
          <Stat eyebrow="Active clients now" value={figures ? String(figures.active) : nowBlank} caption={figures && `${figures.paused} paused`} />
        </section>
        <Trends trends={trends} />
        <div data-sheet-row="" className={cn('grid items-start gap-3', hasMessages ? 'md:grid-cols-2 xl:grid-cols-4' : 'lg:grid-cols-3')}>
          <Panel>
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
                <>
                <Rows>
                  {activity.data.slice(0, recent.limit).map((a) => (
                    <li key={`${a.kind}${a.id}`}>
                      <p className="m-0 text-sm">
                        <ColourDot colour={a.kind === 'status' ? stageColour(a.to_status ?? '') : typeColour(a.type ?? '')} />{' '}
                        <Link to={`/o/${a.org_slug}${a.kind === 'interaction' ? `#i-${a.id}` : ''}`} className={LINK}>{a.org_name}</Link>
                        <span className="text-muted-foreground" aria-hidden="true"> · </span>
                        <span>{what(a)}</span>
                      </p>
                      <div className="text-xs text-muted-foreground">{ownerName(meta.owners, a.by_email)} · {ago(a.at)}</div>
                    </li>
                  ))}
                </Rows>
                {recent.line}
                </>
              )}
            </PanelContent>
          </Panel>
          <Panel>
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
                        <span className="flex flex-wrap items-center gap-1">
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
          <Panel>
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
                <>
                  {tickError && <Alert variant="destructive"><AlertDescription>{tickError}</AlertDescription></Alert>}
                  <Rows>
                    {steps.data.map((st) => (
                      <li key={st.id} className="flex items-start gap-2">
                        <Checkbox className="mt-0.5" checked={false} disabled={ticking || !st.text.trim()}
                          aria-label={`Mark done: ${st.text || 'step'}`} onCheckedChange={() => void tick(st)} />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <p className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
                            {st.due ? <DueDate due={st.due} /> : <span className="text-muted-foreground">No date</span>}
                            {st.start_time && <span className="text-xs">{st.start_time}</span>}
                            <Link to={`/o/${st.org_slug}`} className={LINK} onClick={(e) => openInPlace(e, () => drawer.open(st.org_slug))}>{st.org_name}</Link>
                          </p>
                          {st.text && <p className="m-0 text-xs text-muted-foreground">{st.text}</p>}
                        </div>
                      </li>
                    ))}
                  </Rows>
                </>
              )}
            </PanelContent>
          </Panel>
          {messages.error ? (
            <Panel>
              <PanelHeader>
                <PanelTitle>Costs one message, already written</PanelTitle>
              </PanelHeader>
              <PanelContent>
                <Alert variant="destructive"><AlertDescription>{messages.error.message}</AlertDescription></Alert>
              </PanelContent>
            </Panel>
          ) : hasMessages && (
            <Panel>
              <PanelHeader>
                <PanelTitle>Costs one message, already written</PanelTitle>
                <PanelAction><PanelCount>{msgs.length}</PanelCount></PanelAction>
              </PanelHeader>
              <PanelContent>
                <Rows aria-label="Suggested messages">
                  {msgs.map((m) => (
                    <li key={m.id}><SuggestedMessage message={m} showOrg onChanged={() => { messages.reload(); activity.reload(); orgs.reload(); attention.reload() }} /></li>
                  ))}
                </Rows>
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
    </div>
  )
}
