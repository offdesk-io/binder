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
import { StepEntry } from '../components/StepEntry'
import { clock, onDay, todayIso } from '../lib/format'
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

/** One thing on a day, drawn as the compact step card, one line: a tick on a next step (an empty slot on a logged
 * one), the time of day when there is one, the type tag, the organisation and the text, cut short with an ellipsis
 * (the full text is the card's tooltip). The day is the column it sits in. A next step the API marks overdue says so.
 * A next step is on the blue, a logged interaction on a neutral grey, faded when before today. A click anywhere on the
 * card opens the record. */
function Event({ item, today, onOpen, onDone }: { item: CalendarItem; today: string; onOpen: Open; onDone: Finish }) {
  const step = item.kind === 'next_step'
  const past = !step && item.date < today
  return (
    <StepEntry
      kind={step ? 'next' : 'past'}
      type={item.type}
      hideDate
      time={itemTime(item)}
      overdue={item.overdue}
      org={{ name: item.org_name, slug: item.org_slug }}
      text={item.text}
      compact
      className={step ? 'tn-custom-event' : past ? 'tn-custom-event tn-custom-event-logged tn-custom-event-past' : 'tn-custom-event tn-custom-event-logged'}
      openKey={item.org_slug}
      onClick={() => onOpen(item.org_slug)}
      onDone={step ? () => onDone(item) : undefined}
      doneLabel={`Mark done: ${item.org_name}`}
    />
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
  // A next step's checkbox ticks that step done, as in the record's Next steps. No undo: the log entry can be edited in
  // the timeline. A 409 means the step changed since the page loaded, so the reload shows what it is now.
  const [failed, setFailed] = useState<string>()
  const [marking, setMarking] = useState(false)
  async function markDone(item: CalendarItem) {
    if (marking) return
    setMarking(true)
    setFailed(undefined)
    try {
      await api.stepDone(item.id, { updated_at: item.updated_at })
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) setFailed(e instanceof Error ? e.message : String(e))
    } finally {
      setMarking(false)
      reload()
    }
  }
  // Dragging a card to another day (desktop only). A next step's due date is the step's own; a logged interaction keeps
  // its time of day. The promise holds the card on the new day until the answer; the month reloads whatever it is,
  // a 409 just shows what the record is now, and any other error is shown and puts the card back.
  async function move(item: CalendarItem, newDate: string) {
    setFailed(undefined)
    try {
      if (item.kind === 'next_step') await api.patchStep(item.id, { due: newDate, updated_at: item.updated_at })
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
                      <li key={u.id}>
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
