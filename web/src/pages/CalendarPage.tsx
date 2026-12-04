import { Alert, Button, CalendarView, ColumnEmpty, Dropdown } from '@tiagopedras/tenon'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api/endpoints'
import type { CalendarItem } from '../api/types'
import { useSession } from '../app/session'
import { Loading } from '../components/Loading'
import { OrgDrawer } from '../components/OrgDrawer'
import { label, todayIso } from '../lib/format'
import { dayName, monthDays, monthName, monthOf, shiftMonth } from '../lib/months'
import { openInPlace } from '../lib/openInPlace'
import { byOwner, ownerOptions, useOwnerFilter } from '../lib/ownerFilter'
import { useApi } from '../lib/useApi'
import { useIsPhone } from '../lib/useIsPhone'
import { useOrgDrawer } from '../lib/useOrgDrawer'

const key = (i: CalendarItem) => `${i.kind}${i.id}`

/** One thing on a day: what it is (Next step, or the interaction's type), the organisation, and its text. Only a
 * logged interaction before today is faded. A next step past its day says Overdue. */
function Event({ item, today, onOpen }: { item: CalendarItem; today: string; onOpen: (slug: string) => void }) {
  const step = item.kind === 'next_step'
  const before = item.date < today
  return (
    <button type="button" className={!step && before ? 'tn-custom-event tn-custom-event-past' : 'tn-custom-event'}
      data-org-open={item.org_slug} onClick={() => onOpen(item.org_slug)}>
      <span className="tn-custom-event-label">
        <span>{step ? 'Next step' : label(item.type ?? '')}</span>
        {step && before && <span className="tn-custom-event-overdue">Overdue</span>}
      </span>
      <span className="tn-custom-event-org">{item.org_name}</span>
      {item.text && <span className="tn-custom-clamp">{item.text}</span>}
    </button>
  )
}

/** The phone's month: seven columns don't fit, so the days with something on them are listed, oldest first. The items
 * arrive in day order. */
function DayList({ month, items, today, onOpen }: { month: string; items: CalendarItem[]; today: string; onOpen: (slug: string) => void }) {
  const days = Array.from(new Set(items.map((i) => i.date)))
  return (
    <section className="tn-stack" aria-labelledby="month">
      <h2 id="month" className="tn-custom-group-title">{monthName(month)}</h2>
      {days.map((d) => (
        <section key={d} className={d === today ? 'tn-custom-day tn-custom-day-today' : 'tn-custom-day'} aria-labelledby={`day-${d}`}>
          <h3 id={`day-${d}`} className="tn-custom-day-name">{dayName(d)}{d === today && ' · Today'}</h3>
          <ul className="tn-custom-day-items">
            {items.filter((i) => i.date === d).map((i) => <li key={key(i)}><Event item={i} today={today} onOpen={onOpen} /></li>)}
          </ul>
        </section>
      ))}
    </section>
  )
}

/** Next steps on their due days and logged interactions on theirs, one month at a time. The month is kept in the
 * address as ?month=YYYY-MM; without it the page shows this month. */
export function CalendarPage() {
  const { meta, me } = useSession()
  const [params, setParams] = useSearchParams()
  const asked = params.get('month') ?? ''
  const thisMonth = monthOf(todayIso())
  const month = /^(19|2\d)\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : thisMonth
  const [from, to] = monthDays(month)
  const feed = useApi(() => api.calendar(from, to), [from, to])
  const orgs = useApi(() => api.orgs(), [])
  const [owner, setOwner] = useOwnerFilter()
  const drawer = useOrgDrawer()
  const phone = useIsPhone()

  function show(next: string) {
    const p = new URLSearchParams(params)
    if (next === thisMonth) p.delete('month')
    else p.set('month', next)
    setParams(p, { replace: true })
  }

  const reload = () => { feed.reload(); orgs.reload() }
  const items = byOwner(feed.data?.items ?? [], owner)
  const undated = byOwner(feed.data?.undated ?? [], owner)
  const today = feed.data?.today ?? todayIso()

  return (
    <div className="tn-stack">
      <h1 className="tn-custom-sr-only">Calendar</h1>
      <div className="tn-custom-filterbar">
        <Dropdown className="tn-custom-filter" aria-label="Handled by" value={owner} onChange={setOwner}
          options={ownerOptions(orgs.data ?? [], me.email, owner, meta.owners)} />
        <div className="tn-custom-month" role="group" aria-label="Month">
          <Button size="sm" variant="secondary" aria-label="Previous month" onClick={() => show(shiftMonth(month, -1))}>←</Button>
          <Button size="sm" variant="secondary" onClick={() => show(thisMonth)}>Today</Button>
          <Button size="sm" variant="secondary" aria-label="Next month" onClick={() => show(shiftMonth(month, 1))}>→</Button>
        </div>
      </div>
      {feed.error ? (
        <Alert tone="error">{feed.error.message}</Alert>
      ) : (
        <>
          {/* The month is drawn at once and filled when the answer is in. */}
          {phone ? (
            <DayList month={month} items={items} today={today} onOpen={drawer.open} />
          ) : (
            <CalendarView
              items={items}
              months={[month]}
              today={today}
              layout="stack"
              getKey={key}
              getDate={(i) => i.date}
              renderItem={(i) => <Event item={i} today={today} onOpen={drawer.open} />}
            />
          )}
          {!feed.data ? (
            <Loading />
          ) : (
            <>
              {items.length === 0 && (
                <ColumnEmpty>{owner ? 'Nothing matches these filters this month.' : 'Nothing on this month.'}</ColumnEmpty>
              )}
              {undated.length > 0 && (
                <section className="tn-stack" aria-labelledby="undated">
                  <h2 id="undated" className="tn-custom-group-title">Next steps with no date ({undated.length})</h2>
                  <ul className="tn-custom-rows">
                    {undated.map((u) => (
                      <li key={u.org_id}>
                        <p className="tenon-body">
                          <Link to={`/o/${u.org_slug}`} data-org-open={u.org_slug}
                            onClick={(e) => openInPlace(e, () => drawer.open(u.org_slug))}>{u.org_name}</Link>
                          <span className="tn-custom-faint" aria-hidden="true"> · </span>
                          <span>{u.text}</span>
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </>
      )}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={reload} onDeleted={reload} />
    </div>
  )
}
