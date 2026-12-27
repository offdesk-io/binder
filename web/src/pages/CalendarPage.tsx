import { CalendarView } from '@/components/ui/calendar-view'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Button } from '@tiagopedras/tenon/react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { cn } from '@/lib/utils'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { CalendarItem, Org, UndatedStep } from '../api/types'
import { useSession } from '../app/session'
import { CalendarRow } from '../components/CalendarRow'
import { CalendarFeeds } from '../components/CalendarFeeds'
import { FilterBar } from '../components/FilterBar'
import { Loading } from '../components/Loading'
import { OrgDrawer } from '../components/OrgDrawer'
import { OrgPicker } from '../components/OrgPicker'
import { StepModal } from '../components/StepModal'
import { clock, onDay, todayIso } from '../lib/format'
import { dayName, gridDays, monthName, monthOf, shiftMonth } from '../lib/months'
import { byOwner, ownerOptions, useOwnerFilter } from '../lib/ownerFilter'
import { useApi } from '../lib/useApi'
import { useIsPhone } from '../lib/useIsPhone'
import { useIsWide } from '../lib/useIsWide'
import { useOffdesk } from '../lib/useOffdesk'
import { useOrgDrawer } from '../lib/useOrgDrawer'
import { useUrlText } from '../lib/useUrlState'

/** A busy day folds behind See all past this many. The calendar lists a day's untimed items first, and only a logged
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
/** A burst of wheel events (one flick, momentum included) ends after this many ms with none. */
const WHEEL_PAUSE_MS = 180

const shows = (show: Show, i: CalendarItem) => show === 'all' || (show === 'steps') === (i.kind === 'next_step')

/** True when the item's organisation or text contains `needle`, ignoring case. An empty needle matches all. */
const matchesItem = (i: { org_name: string; title: string; text: string | null }, needle: string) => {
  const n = needle.trim().toLowerCase()
  return !n || [i.org_name, i.title, i.text].some((v) => v?.toLowerCase().includes(n))
}

type Open = (slug: string) => void
/** Marks a step done, by its id and the `updated_at` it came with; the page reloads after, whatever the answer. */
type Finish = (id: number, updatedAt: string) => void

/** What a step carries when it is dragged from the no-date column to a day. */
const STEP_MIME = 'application/x-binder-step'

/** The time shown first on a card: when a logged interaction happened, or a next step's start time. */
const itemTime = (i: CalendarItem) => i.start_time ?? clock(i.at)

/** One thing on a day, drawn as a bare row (CalendarRow): a dot for its type, the time of day when there is one, and its
 * title, "<Verb> <person>". The day is the column it sits in. A next step the API marks overdue says so to a screen
 * reader and is drawn in the error colour. A logged interaction before today is faded. A click on the row opens the
 * record; the full text is the row's tooltip. */
function Event({ item, today, onOpen, onDone }: { item: CalendarItem; today: string; onOpen: Open; onDone: Finish }) {
  const step = item.kind === 'next_step'
  return (
    <CalendarRow
      type={item.type}
      time={itemTime(item)}
      title={item.title}
      text={item.text}
      overdue={item.overdue}
      past={!step && item.date < today}
      openKey={item.org_slug}
      onOpen={() => onOpen(item.org_slug)}
      onDone={step ? () => onDone(item.id, item.updated_at) : undefined}
      doneLabel={`Mark done: ${item.title}`}
    />
  )
}

const DAY_ITEMS = 'm-0 flex list-none flex-col gap-2 p-0'

/** The phone's month: seven columns don't fit, so the days with something on them are listed, oldest first. The items
 * arrive in day order. */
function DayList({ month, items, today, onOpen, onDone, titled }: { month: string; items: CalendarItem[]; today: string; onOpen: Open; onDone: Finish; titled: boolean }) {
  const days = Array.from(new Set(items.map((i) => i.date)))
  return (
    <section className="flex flex-col gap-4" aria-labelledby="month">
      {titled && <h2 id="month" className="m-0 font-heading text-base font-medium">{monthName(month)}</h2>}
      {days.map((d) => (
        <section key={d} className="flex flex-col gap-2" aria-labelledby={`day-${d}`}>
          <h3 id={`day-${d}`} data-day-head="" data-today={d === today ? '' : undefined} className={cn('m-0 text-sm font-medium text-muted-foreground', d === today && 'text-foreground')}>{dayName(d)}{d === today && ' · Today'}</h3>
          <ul className={DAY_ITEMS}>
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
  // The days either side that fill the grid show their items and take drops, so they are asked for too.
  const [from, to] = gridDays(month)
  const feed = useApi(() => api.calendar(from, to), [from, to])
  const orgs = useApi(() => api.orgs(), [])
  const [owner, setOwner] = useOwnerFilter()
  const [find, setFind] = useUrlText()
  const drawer = useOrgDrawer()
  const askedShow = params.get('show')
  const showing: Show = askedShow === 'steps' || askedShow === 'logged' ? askedShow : 'all'
  const phone = useIsPhone()
  const offdesk = useOffdesk()

  /** Sets one setting in the address, or takes it out when it is the usual one. */
  function keep(name: string, value: string, usual: string) {
    const p = new URLSearchParams(params)
    if (value === usual) p.delete(name)
    else p.set(name, value)
    setParams(p, { replace: true })
  }
  const show = (next: string) => keep('month', next, thisMonth)

  // Wheel over the month grid steps the month, down for the next. A day's list that is taller than its cell scrolls
  // itself. A trackpad flick fires events for a second or more as its momentum dies away, so one burst, which ends
  // after a short pause with no events, steps one month. The step is the only event that is prevented.
  const grid = useRef<HTMLDivElement>(null)
  const lastWheel = useRef(0)
  const stepped = useRef(false)
  const onWheel = useRef((_e: WheelEvent) => {})
  onWheel.current = (e) => {
    if (e.ctrlKey || e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    const list = e.target instanceof Element ? e.target.closest('[data-slot="calendar-day-items"]') : null
    if (list && list.scrollHeight > list.clientHeight) return
    const now = Date.now()
    if (now - lastWheel.current > WHEEL_PAUSE_MS) stepped.current = false
    lastWheel.current = now
    if (stepped.current) return
    stepped.current = true
    e.preventDefault()
    show(shiftMonth(month, e.deltaY > 0 ? 1 : -1))
  }
  useEffect(() => {
    const el = grid.current
    if (!el) return
    const on = (e: WheelEvent) => onWheel.current(e)
    el.addEventListener('wheel', on, { passive: false })
    return () => el.removeEventListener('wheel', on)
  }, [phone])

  const reload = () => { feed.reload(); orgs.reload() }
  // "Add new": a next step belongs to an organisation, so one is picked first, then the record's own step form opens
  // for it. Its people load once it is picked.
  const [picking, setPicking] = useState(false)
  const [adding, setAdding] = useState<Org>()
  const people = useApi(() => (adding ? api.contacts(adding.id) : Promise.resolve(undefined)), [adding?.id])
  // A next step's checkbox ticks that step done, as in the record's Next steps. No undo: the log entry can be edited in
  // the timeline. A 409 means the step changed since the page loaded, so the reload shows what it is now.
  const [failed, setFailed] = useState<string>()
  const [marking, setMarking] = useState(false)
  async function markDone(id: number, updatedAt: string) {
    if (marking) return
    setMarking(true)
    setFailed(undefined)
    try {
      await api.stepDone(id, { updated_at: updatedAt })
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
    await change(() => item.kind === 'next_step'
      ? api.patchStep(item.id, { due: newDate, updated_at: item.updated_at })
      : api.patchInteraction(item.id, { happened_at: onDay(item.at ?? '', newDate), updated_at: item.updated_at }))
  }
  /** A step from the no-date column dropped on a day: it takes that day as its due date. */
  const dateStep = (u: UndatedStep, newDate: string) =>
    change(() => api.patchStep(u.id, { due: newDate, updated_at: u.updated_at })).catch(() => {})
  async function change(send: () => Promise<unknown>) {
    setFailed(undefined)
    try {
      await send()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return
      setFailed(e instanceof Error ? e.message : String(e))
      throw e
    } finally {
      reload()
    }
  }
  const items = byOwner(feed.data?.items ?? [], owner).filter((i) => shows(showing, i) && matchesItem(i, find))
  // What is listed or said of "this month" leaves the neighbouring days out.
  const monthItems = items.filter((i) => i.date.startsWith(month))
  // Only next steps can be without a date.
  const undated = showing === 'logged' ? [] : byOwner(feed.data?.undated ?? [], owner).filter((u) => matchesItem(u, find))
  const today = feed.data?.today ?? todayIso()

  // From a large laptop up the month fills the window below the top bars. Its top edge is measured, since the bars'
  // height is theirs to change: again on a resize, and whenever the page's body changes size (the bars wrapping, a
  // notice above the page). What sits inside the page (the filter bar wrapping, an alert) is the stylesheet's, since
  // the grid takes whatever height is left.
  const wide = useIsWide()
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = page.current
    if (!el) return
    const measure = () => el.style.setProperty('--cal-top', `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`)
    measure()
    window.addEventListener('resize', measure)
    const watch = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    watch?.observe(document.body)
    return () => {
      window.removeEventListener('resize', measure)
      watch?.disconnect()
    }
  }, [])

  // A step dragged in from the no-date column lands on a day of the grid. The calendar's own drag only knows its own
  // items, so the drop is read here, off the day's cell, which is lit with the same data-drop the calendar uses.
  const lit = useRef<HTMLElement | null>(null)
  const unlight = () => { if (lit.current) delete lit.current.dataset.drop; lit.current = null }
  const dayOf = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes(STEP_MIME)) return null
    const cell = (e.target as Element).closest?.('td[data-day]')
    return cell instanceof HTMLElement ? cell : null
  }
  const dragOver = (e: DragEvent) => {
    const cell = dayOf(e)
    if (!cell) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (lit.current !== cell) { unlight(); cell.dataset.drop = ''; lit.current = cell }
  }
  const drop = (e: DragEvent) => {
    const cell = dayOf(e)
    unlight()
    if (!cell) return
    e.preventDefault()
    const u = undated.find((x) => x.id === Number(e.dataTransfer.getData(STEP_MIME)))
    if (u && cell.dataset.day) void dateStep(u, cell.dataset.day)
  }

  const views = <SegmentedControl aria-label="Show" value={showing} onChange={(v) => keep('show', v, 'all')} options={SHOW_OPTIONS} />
  const steps = (
    <div data-slot="month-steps" className="flex gap-1" role="group" aria-label="Month">
      <Button size="sm" variant="outline" aria-label="Previous month" onClick={() => show(shiftMonth(month, -1))}>←</Button>
      <Button size="sm" variant="outline" onClick={() => show(thisMonth)}>Today</Button>
      <Button size="sm" variant="outline" aria-label="Next month" onClick={() => show(shiftMonth(month, 1))}>→</Button>
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">Calendar</h1>
      {/* From a large laptop up the month fills the window under the top bars (--cal-top is measured above), less
          the main area's bottom padding, so the document is exactly one window tall. */}
      <div
        ref={page}
        data-slot="calendar-page"
        className="flex flex-col gap-4 min-[1200px]:h-[calc(100dvh-var(--cal-top,9rem)-3rem)] min-[1200px]:min-h-[28rem]"
      >
        {/* The OFFDESK themes lead with the month, whose name is its heading, and move the view switch to the right
            with the filters. The markup moves, so Tab follows what is seen. */}
        <FilterBar
          left={offdesk ? <>{steps}<h2 id="month" data-month-name="">{monthName(month)}</h2></> : <>{views}{steps}</>}
          endStart={offdesk && views}
          find={find} onFind={setFind} noun="calendar"
          owner={{ value: owner, onChange: setOwner, options: ownerOptions(orgs.data ?? [], me.email, owner, meta.owners) }}
          onAdd={() => setPicking(true)} />
        {failed && <Alert variant="destructive"><AlertDescription>{failed}</AlertDescription></Alert>}
        {feed.error ? (
          <Alert variant="destructive"><AlertDescription>{feed.error.message}</AlertDescription></Alert>
        ) : (
          // The month, and the steps with no date in a narrow column to its right (below it on a phone).
          <div
            data-slot="calendar-body"
            data-aside={undated.length > 0 ? '' : undefined}
            className={cn(
              'grid grid-cols-[minmax(0,1fr)] items-start gap-4 min-[1200px]:min-h-0 min-[1200px]:flex-[1_1_auto] min-[1200px]:items-stretch',
              undated.length > 0 && 'md:grid-cols-[minmax(0,1fr)_16rem]',
            )}
          >
            <div className="flex min-w-0 flex-col gap-4 min-[1200px]:h-full min-[1200px]:min-h-0">
              {/* The month is drawn at once and filled when the answer is in. */}
              {phone ? (
                <DayList titled={!offdesk} month={month} items={monthItems} today={today} onOpen={drawer.open} onDone={markDone} />
              ) : (
                <div ref={grid} data-slot="calendar-grid" className="min-[1200px]:h-full min-[1200px]:min-h-0" onDragOver={dragOver} onDragLeave={unlight} onDrop={drop}>
                              <CalendarView
                    items={items}
                    months={[month]}
                    labelledBy={offdesk ? 'month' : undefined}
                    today={today}
                    fill
                    getKey={key}
                    getDate={(i) => i.date}
                    getTime={itemTime}
                    maxPerDay={wide ? undefined : MAX_PER_DAY}
                    onMoveItem={move}
                    renderItem={(i) => <Event item={i} today={today} onOpen={drawer.open} onDone={markDone} />}
                  />
                </div>
              )}
              {!feed.data ? (
                <Loading />
              ) : (
                monthItems.length === 0 && (
                  <EmptyNote>{owner || find.trim() ? 'Nothing matches these filters this month.' : NOTHING[showing]}</EmptyNote>
                )
              )}
            </div>
            {feed.data && undated.length > 0 && (
              <section data-slot="undated" className="flex min-w-0 flex-col gap-4 min-[1200px]:max-h-full min-[1200px]:overflow-y-auto" aria-labelledby="undated">
                <h2 id="undated" data-mono={offdesk ? '' : undefined} className="m-0 font-heading text-base font-medium">
                  {offdesk ? 'Next steps / no date' : 'Next steps with no date'} ({undated.length})
                </h2>
                <ul className={DAY_ITEMS}>
                  {undated.map((u) => (
                    <li key={u.id} draggable={!phone}
                      onDragStart={(e) => { e.dataTransfer.setData(STEP_MIME, String(u.id)); e.dataTransfer.effectAllowed = 'move' }}>
                      <CalendarRow
                        type={u.type}
                        title={u.title}
                        text={u.text}
                        openKey={u.org_slug}
                        onOpen={() => drawer.open(u.org_slug)}
                        onDone={() => void markDone(u.id, u.updated_at)}
                        doneLabel={`Mark done: ${u.title}`}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
      <CalendarFeeds />
      <OrgPicker open={picking} orgs={orgs.data} onClose={() => setPicking(false)}
        onPick={(o) => { setPicking(false); setAdding(o) }} />
      {adding && (
        <StepModal
          open
          kind="next"
          orgId={adding.id}
          contacts={people.data}
          subtitle={adding.name}
          onClose={() => setAdding(undefined)}
          onSaved={() => { setAdding(undefined); reload() }}
        />
      )}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={reload} onDeleted={reload} />
    </div>
  )
}
