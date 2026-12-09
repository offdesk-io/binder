import { Alert, Button, CalendarView, ColumnEmpty, Dropdown, SegmentedControl } from '@tiagopedras/tenon'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { CalendarItem } from '../api/types'
import { useSession } from '../app/session'
import { CalendarFeeds } from '../components/CalendarFeeds'
import { Loading } from '../components/Loading'
import { OrgDrawer } from '../components/OrgDrawer'
import { clock, label, onDay, todayIso } from '../lib/format'
import { dayName, monthDays, monthName, monthOf, shiftMonth } from '../lib/months'
import { openInPlace } from '../lib/openInPlace'
import { byOwner, ownerOptions, useOwnerFilter } from '../lib/ownerFilter'
import { useApi } from '../lib/useApi'
import { useIsPhone } from '../lib/useIsPhone'
import { useOrgDrawer } from '../lib/useOrgDrawer'

/** A busy day folds behind See all past this many. Tenon lists a day's untimed items first, and only a logged
 * interaction has a time, so the next steps are the ones that stay in view. */
const MAX_PER_DAY = 3

const key = (i: CalendarItem) => `${i.kind}${i.id}`

/** What the calendar shows, kept in the address as ?show=; without it, everything. */
type Show = 'all' | 'steps' | 'logged'
const SHOW_OPTIONS: { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'steps', label: 'Next steps' },
  { value: 'logged', label: 'Logged' },
]
const NOTHING: Record<Show, string> = {
  all: 'Nothing on this month.',
  steps: 'No next steps due this month.',
  logged: 'Nothing logged this month.',
}
const shows = (show: Show, i: CalendarItem) => show === 'all' || (show === 'steps') === (i.kind === 'next_step')

type Open = (slug: string) => void
/** Marks a next step done; the page reloads after, whatever the answer. */
type Finish = (item: CalendarItem) => void

/** The time shown first on a card: when a logged interaction happened, or a next step's start time. */
const itemTime = (i: CalendarItem) => i.start_time ?? clock(i.at)

/** One thing on a day, as one wrapping line: Overdue and the time of day first when there are any (a logged
 * interaction, or a next step with a start time), then what it is (Next step, or the interaction's type), the organisation, and its text.
 * Only a logged interaction before today is faded. A next step the API marks overdue says so, and every next step
 * starts with a checkbox that marks it done, beside the card's button. */
function Event({ item, today, onOpen, onDone }: { item: CalendarItem; today: string; onOpen: Open; onDone: Finish }) {
  const step = item.kind === 'next_step'
  const past = !step && item.date < today
  const time = itemTime(item)
  const sep = <span className="tn-custom-event-sep" aria-hidden="true"> &gt; </span>
  const card = (
    <button type="button" className={past ? 'tn-custom-event tn-custom-event-past' : 'tn-custom-event'}
      data-org-open={item.org_slug} onClick={() => onOpen(item.org_slug)}>
      {item.overdue && <span className="tn-custom-event-pill tn-custom-event-overdue">Overdue</span>}
      {time && <span className="tn-custom-event-time">{time}</span>}
      {step
        ? <span className="tn-custom-event-pill tn-custom-event-label">Next step</span>
        : <span className="tn-custom-event-label">{label(item.type ?? '')}</span>}
      {sep}
      <span className="tn-custom-event-org">{item.org_name}</span>
      {item.text && <>{sep}<span className="tn-custom-event-text">{item.text}</span></>}
    </button>
  )
  if (!step) return card
  return (
    <div className="tn-custom-event-row">
      <input type="checkbox" className="tn-custom-event-check" checked={false}
        aria-label={`Mark done: ${item.org_name}`} onChange={() => onDone(item)} />
      {card}
    </div>
  )
}

/** The phone's month: seven columns don't fit, so the days with something on them are listed, oldest first. The items
 * arrive in day order. */
function DayList({ month, items, today, onOpen, onDone }: { month: string; items: CalendarItem[]; today: string; onOpen: Open; onDone: Finish }) {
  const days = Array.from(new Set(items.map((i) => i.date)))
  return (
    <section className="tn-stack" aria-labelledby="month">
      <h2 id="month" className="tn-custom-group-title">{monthName(month)}</h2>
      {days.map((d) => (
        <section key={d} className={d === today ? 'tn-custom-day tn-custom-day-today' : 'tn-custom-day'} aria-labelledby={`day-${d}`}>
          <h3 id={`day-${d}`} className="tn-custom-day-name">{dayName(d)}{d === today && ' · Today'}</h3>
          <ul className="tn-custom-day-items">
            {items.filter((i) => i.date === d).map((i) => <li key={key(i)}><Event item={i} today={today} onOpen={onOpen} onDone={onDone} /></li>)}
          </ul>
        </section>
      ))}
    </section>
  )
}

/** Next steps on their due days and logged interactions on theirs, one month at a time. The month is kept in the
 * address as ?month=YYYY-MM; without it the page shows this month. ?show=steps or ?show=logged narrows it to one of
 * the two. */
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
  const askedShow = params.get('show')
  const showing: Show = askedShow === 'steps' || askedShow === 'logged' ? askedShow : 'all'
  const phone = useIsPhone()

  /** Sets one setting in the address, or takes it out when it is the usual one. */
  function keep(name: string, value: string, usual: string) {
    const p = new URLSearchParams(params)
    if (value === usual) p.delete(name)
    else p.set(name, value)
    setParams(p, { replace: true })
  }
  const show = (next: string) => keep('month', next, thisMonth)

  const reload = () => { feed.reload(); orgs.reload() }
  // A next step's checkbox does the drawer's Mark done. No undo: the log entry can be edited in the timeline. A 409
  // means the record changed since the page loaded, so the reload shows what it is now.
  const [failed, setFailed] = useState<string>()
  const [marking, setMarking] = useState(false)
  async function markDone(item: CalendarItem) {
    if (marking) return
    setMarking(true)
    setFailed(undefined)
    try {
      await api.nextStepDone(item.org_id, { updated_at: item.updated_at })
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) setFailed(e instanceof Error ? e.message : String(e))
    } finally {
      setMarking(false)
      reload()
    }
  }
  // Dragging a card to another day (desktop only). A next step's due date is the record's; a logged interaction keeps
  // its time of day. The promise holds the card on the new day until the answer; the month reloads whatever it is,
  // a 409 just shows what the record is now, and any other error is shown and puts the card back.
  async function move(item: CalendarItem, newDate: string) {
    setFailed(undefined)
    try {
      if (item.kind === 'next_step') await api.patchOrg(item.org_id, { next_step_due: newDate, updated_at: item.updated_at })
      else await api.patchInteraction(item.id, { happened_at: onDay(item.at ?? '', newDate), updated_at: item.updated_at })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return
      setFailed(e instanceof Error ? e.message : String(e))
      throw e
    } finally {
      reload()
    }
  }
  const items = byOwner(feed.data?.items ?? [], owner).filter((i) => shows(showing, i))
  // Only next steps can be without a date.
  const undated = showing === 'logged' ? [] : byOwner(feed.data?.undated ?? [], owner)
  const today = feed.data?.today ?? todayIso()

  return (
    <div className="tn-stack">
      <h1 className="tn-custom-sr-only">Calendar</h1>
      <div className="tn-custom-filterbar">
        <SegmentedControl aria-label="Show" value={showing} onChange={(v) => keep('show', v, 'all')} options={SHOW_OPTIONS} />
        <Dropdown className="tn-custom-filter" aria-label="Handled by" value={owner} onChange={setOwner}
          options={ownerOptions(orgs.data ?? [], me.email, owner, meta.owners)} />
        <div className="tn-custom-month" role="group" aria-label="Month">
          <Button size="sm" variant="secondary" aria-label="Previous month" onClick={() => show(shiftMonth(month, -1))}>←</Button>
          <Button size="sm" variant="secondary" onClick={() => show(thisMonth)}>Today</Button>
          <Button size="sm" variant="secondary" aria-label="Next month" onClick={() => show(shiftMonth(month, 1))}>→</Button>
        </div>
      </div>
      {failed && <Alert tone="error">{failed}</Alert>}
      {feed.error ? (
        <Alert tone="error">{feed.error.message}</Alert>
      ) : (
        <>
          {/* The month is drawn at once and filled when the answer is in. */}
          {phone ? (
            <DayList month={month} items={items} today={today} onOpen={drawer.open} onDone={markDone} />
          ) : (
            <CalendarView
              items={items}
              months={[month]}
              today={today}
              layout="stack"
              getKey={key}
              getDate={(i) => i.date}
              getTime={itemTime}
              maxPerDay={MAX_PER_DAY}
              onMoveItem={move}
              renderItem={(i) => <Event item={i} today={today} onOpen={drawer.open} onDone={markDone} />}
            />
          )}
          {!feed.data ? (
            <Loading />
          ) : (
            <>
              {items.length === 0 && (
                <ColumnEmpty>{owner ? 'Nothing matches these filters this month.' : NOTHING[showing]}</ColumnEmpty>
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
      <CalendarFeeds />
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={reload} onDeleted={reload} />
    </div>
  )
}
