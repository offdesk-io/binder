import * as React from 'react'
import { cn } from '@/lib/utils'

/* Month grids with things on their days: a calendar view with the parts
 * Binder's calendar uses. Each month is a table, weeks as rows and weekdays
 * as column heads, because that is what a screen reader walks by row and
 * column; weeks start on Monday and dates are local YYYY-MM-DD.
 *
 * With `onMoveItem` an item can be dragged to another day, as a card is
 * dragged between the Board's columns: the fade waits a tick for the
 * browser's picture, the picture is the whole item, the day cell claims the
 * drop, and the drop is the real end of the drag. The calendar never moves
 * an item itself. It draws the app's items, plus the ones it is holding: one
 * waiting on the app's answer, faded and not draggable, or one the app has
 * said yes to and not yet moved in its items. A hold lets go once the items
 * show the item off the day it left.
 *
 * The wrapper each item sits in is what is dragged and what takes focus, so
 * a click on a button or checkbox inside it still reaches that control.
 * Space picks a focused item up, the arrows carry it a day or a week, Space
 * or Enter puts it down through the same `onMoveItem`, and Escape puts it
 * back, each step said in a live region.
 *
 * With one month shown, every day drawn is a day: those of the months either
 * side that fill its first and last weeks draw their items, take a drop and
 * are marked when today, so the app gives items for the whole grid. With
 * several months shown such a day is drawn bare, since it has its own cell in
 * its own month and an item must not show, or take a drop, twice.
 *
 * A day cell carries data-day, and data-outside for a day of the months
 * either side. One lit as a drop target carries data-drop, which a page that
 * drops its own things on a day can set too.
 *
 * `fill`: from 1200px up the calendar takes its parent's height, the weeks
 * share it equally, and a day with more items than fit scrolls inside itself. */

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

interface CalendarViewItemContext {
  /** The day it sits on, as `YYYY-MM-DD`. */
  date: string
  /** `HH:MM`, or empty for an item with no time. */
  time: string
  /** Being dragged, so drawn faded. */
  dragging: boolean
  /** Dropped and waiting on the app's answer. */
  pending: boolean
  /** Picked up from the keyboard. */
  held: boolean
}

interface CalendarViewProps<T> extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  items: T[]
  getKey: (item: T) => string
  /** `YYYY-MM-DD`, or a date and time as `YYYY-MM-DDTHH:MM`. An item with no date, or one that does not parse, is left
   * off. */
  getDate: (item: T) => string | null | undefined
  /** `HH:MM`, when the time is held apart from the date. */
  getTime?: (item: T) => string | null | undefined
  renderItem: (item: T, ctx: CalendarViewItemContext) => React.ReactNode
  /** The name a screen reader hears for an item. Without it, the item's key. */
  getTitle?: (item: T) => string
  /** The months to draw, as `YYYY-MM`. Unset: every month from the first item's to the last's, or this month. */
  months?: string[]
  /** The id of a heading elsewhere that names the one month shown. The month then draws no heading of its own. */
  labelledBy?: string
  /** Today as `YYYY-MM-DD`. Defaults to the clock. */
  today?: string
  /** The most items a day draws. A day with more draws that many and a button that opens its whole list in place and
   * folds it again. Unset: every item. */
  maxPerDay?: number
  /** Makes every item draggable to another day of the months shown, by pointer or keyboard, and answers the drop with
   * the item and its new day. Returning nothing keeps the move. A promise holds the item on the new day, faded, until
   * it settles, and a rejected one, or a throw, puts it back. */
  onMoveItem?: (item: T, newDate: string) => void | Promise<void>
  /** From 1200px up, fill the parent's height. */
  fill?: boolean
}

type Dated<T> = { item: T; date: string; time: string; order: number }
type Held = { key: string; from: string; to: string }
/** An item kept on the day it was dropped on: unsettled while the app answers, settled until its items catch up. */
type CalendarHold = { to: string; was: string; settled: boolean }

const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, iframe, [contenteditable=""], [contenteditable="true"], [tabindex]'
/** A root that stands for the whole item and that Enter can stand in for. */
const ACTIONABLE = 'a[href], button, [role="button"], [role="link"]'

const pad = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const isPromise = (v: unknown): v is Promise<void> => !!v && typeof (v as Promise<unknown>).then === 'function'

/** 'Tuesday 3 November 2026', for the live region. */
function dayName(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return `${WEEKDAYS[(new Date(y, m - 1, d).getDay() + 6) % 7]} ${d} ${MONTHS[m - 1]} ${y}`
}

/** `YYYY-MM-DD` and `HH:MM` out of what an app stores, or null. */
function splitDateTime(value: string | null | undefined): { date: string; time: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(value ?? '')
  return m ? { date: m[1], time: m[2] ?? '' } : null
}

/** The weeks of a month, Monday first, with the days of the months either side filling the first and last week. */
function monthWeeks(year: number, month: number): string[][] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7
  const days = new Date(year, month + 1, 0).getDate()
  const cells = Math.ceil((lead + days) / 7) * 7
  const weeks: string[][] = []
  for (let i = 0; i < cells; i += 1) {
    if (i % 7 === 0) weeks.push([])
    weeks[weeks.length - 1].push(isoDate(new Date(year, month, 1 - lead + i)))
  }
  return weeks
}

function monthRange(first: string, last: string): string[] {
  const out: string[] = []
  let [y, m] = first.split('-').map(Number)
  const [ly, lm] = last.split('-').map(Number)
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${pad(m)}`)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

/** `day` moved by whole days, through the local calendar so a change of clocks never skips or repeats one. */
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return isoDate(new Date(y, m - 1, d + n))
}

/** Where an arrow key carries a held item among `days`, the days of the shown months in order: Left and Right a day,
 * Up and Down a week, stopping at the edge of what is shown. Null for no move. */
function stepDay(days: string[], from: string, key: string): string | null {
  const at = days.indexOf(from)
  if (at < 0) return null
  if (key === 'ArrowLeft' || key === 'ArrowRight') return days[at + (key === 'ArrowLeft' ? -1 : 1)] ?? null
  const to = addDays(from, key === 'ArrowUp' ? -7 : 7)
  return days.includes(to) ? to : null
}

/** A settled hold stands until the item's day in the app's items is no longer the one it was dropped from. */
const holdStands = (hold: CalendarHold, day: string | null | undefined) => !hold.settled || day === hold.was

function CalendarView<T>({
  items, getKey, getDate, getTime, renderItem, getTitle, months, labelledBy, today, maxPerDay, onMoveItem, fill, className, ...rest
}: CalendarViewProps<T>) {
  const base = React.useId()
  const hintId = `${base}-hint`
  const movable = !!onMoveItem
  const now = today ?? isoDate(new Date())
  // A busy day would stretch its whole week, so past the limit it folds. The days opened are held by date, so one
  // stays open while the items change around it.
  const limit = maxPerDay != null && maxPerDay >= 1 ? Math.floor(maxPerDay) : Infinity
  const [openDays, setOpenDays] = React.useState<ReadonlySet<string>>(() => new Set())
  const toggleDay = (day: string) => setOpenDays((prev) => {
    const next = new Set(prev)
    if (!next.delete(day)) next.add(day)
    return next
  })

  const [dragging, setDragging] = React.useState<string | null>(null)
  const [over, setOverState] = React.useState<string | null>(null)
  const [holdState, setHolds] = React.useState<Map<string, CalendarHold>>(() => new Map())
  const [held, setHeld] = React.useState<Held | null>(null)
  const [said, setSaid] = React.useState('')
  // Refs beside the state: the handlers need the drag at once, and `dragging` is held back a tick on purpose.
  const drag = React.useRef<{ key: string; from: string } | null>(null)
  const overRef = React.useRef<string | null>(null)
  const nodes = React.useRef(new Map<string, HTMLElement>())
  // An item moved to another day is a new element there, so focus is put back on it by key after the render.
  const refocus = React.useRef<{ key: string; inner?: number } | null>(null)

  const dated = items.map((item, order) => ({ item, order, at: splitDateTime(getDate(item)) }))
  // Each item's day in the app's items, which a settled hold waits to see change. Holds that no longer stand are
  // dropped here, as the render reads them, and cleared from state below.
  const realDay = new Map<string, string>()
  dated.forEach(({ item, at }) => { if (at) realDay.set(getKey(item), at.date) })
  const holds = new Map<string, CalendarHold>()
  const stale: string[] = []
  holdState.forEach((h, key) => {
    if (holdStands(h, realDay.get(key))) holds.set(key, h)
    else stale.push(key)
  })
  const waiting = (key: string) => holds.get(key)?.settled === false

  const byDay = new Map<string, Dated<T>[]>()
  const byKey = new Map<string, T>()
  dated.forEach(({ item, order, at }) => {
    if (!at) return
    const key = getKey(item)
    byKey.set(key, item)
    const date = held?.key === key ? held.to : holds.get(key)?.to ?? at.date
    const time = getTime?.(item) || at.time
    const list = byDay.get(date) ?? []
    list.push({ item, date, time, order })
    byDay.set(date, list)
  })
  // Untimed first, as the day's standing items, then by the clock. Equal times keep the order the app gave.
  byDay.forEach((list) => list.sort((a, b) =>
    (a.time === b.time ? 0 : !a.time ? -1 : !b.time ? 1 : a.time < b.time ? -1 : 1) || a.order - b.order))

  // The range is read from the app's own dates, so a held item carried to the edge never adds or takes away a month.
  const dates = [...new Set(realDay.values())].sort()
  const shown = months ?? (dates.length ? monthRange(dates[0].slice(0, 7), dates[dates.length - 1].slice(0, 7)) : [now.slice(0, 7)])
  // One month: its neighbours' days in the grid are live too.
  const whole = shown.length === 1
  /** The days that take a drop, in order. */
  const targets = movable ? shown.flatMap((ym) => {
    const [y, m] = ym.split('-').map(Number)
    return monthWeeks(y, m - 1).flat().filter((day) => whole || day.slice(0, 7) === ym)
  }) : []

  const nameOf = (key: string) => {
    const item = byKey.get(key)
    return item && getTitle ? getTitle(item) : key
  }

  const staleKey = stale.join('\u0000')
  React.useEffect(() => {
    if (!staleKey) return
    setHolds((prev) => {
      const next = [...prev].filter(([k, h]) => {
        const item = items.find((i) => getKey(i) === k)
        return holdStands(h, item === undefined ? undefined : splitDateTime(getDate(item))?.date)
      })
      return next.length === prev.size ? prev : new Map(next)
    })
  }, [staleKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // An entry whose root is focusable would be a second stop on the same item, so the root leaves the tab order; the
  // controls inside it keep theirs.
  const drawnSig = movable ? [...byDay].map(([day, list]) => `${day}:${list.map((d) => getKey(d.item)).join(',')}`).join('|') : ''
  React.useEffect(() => {
    if (!movable) return
    nodes.current.forEach((el) => {
      const root = el.firstElementChild
      if (root instanceof HTMLElement && root.matches(FOCUSABLE) && root.getAttribute('tabindex') !== '-1') {
        root.setAttribute('tabindex', '-1')
      }
    })
  }, [drawnSig, movable])

  React.useLayoutEffect(() => {
    const r = refocus.current
    if (!r) return
    const el0 = nodes.current.get(r.key)
    if (!el0 || !el0.isConnected) return
    const el = r.inner == null ? el0 : el0.querySelectorAll<HTMLElement>(FOCUSABLE)[r.inner] ?? el0
    if (document.activeElement !== el) el.focus()
    refocus.current = null
  })

  const setOver = (day: string | null) => {
    if (overRef.current === day) return
    overRef.current = day
    setOverState(day)
  }

  const end = () => {
    drag.current = null
    overRef.current = null
    setDragging(null)
    setOverState(null)
  }

  const commit = (key: string, from: string, to: string, via: 'drag' | 'keyboard') => {
    const item = byKey.get(key)
    if (!item || !onMoveItem) return
    if (via === 'keyboard') refocus.current = { key }
    if (to === from) {
      if (via === 'keyboard') setSaid(`${nameOf(key)} stayed on ${dayName(from)}.`)
      return
    }
    let answer: void | Promise<void>
    try {
      answer = onMoveItem(item, to)
    } catch {
      setSaid(`${nameOf(key)} stayed on ${dayName(from)}.`)
      return
    }
    const hold: CalendarHold = { to, was: realDay.get(key) ?? from, settled: !isPromise(answer) }
    setHolds((prev) => new Map(prev).set(key, hold))
    // A drop onto a day that will fold opens it, so the item is seen landing rather than vanishing behind See all.
    const landing = (byDay.get(to) ?? []).filter((d) => getKey(d.item) !== key).length + 1
    if (landing > limit) setOpenDays((prev) => (prev.has(to) ? prev : new Set(prev).add(to)))
    if (!isPromise(answer)) {
      setSaid(`${nameOf(key)} moved to ${dayName(to)}.`)
      return
    }
    setSaid(`${nameOf(key)} dropped on ${dayName(to)}, waiting.`)
    const done = (ok: boolean) => {
      setHolds((prev) => {
        if (prev.get(key) !== hold) return prev // moved again since
        const next = new Map(prev)
        if (ok) next.set(key, { ...hold, settled: true })
        else next.delete(key)
        return next
      })
      if (via === 'keyboard') refocus.current = { key }
      setSaid(ok ? `${nameOf(key)} moved to ${dayName(to)}.` : `${nameOf(key)} went back to ${dayName(from)}.`)
    }
    answer.then(() => done(true), () => done(false))
  }

  /* ---- pointer drag ---- */

  const itemDrag = (key: string, day: string) => ({
    draggable: true as const,
    onDragStart: (ev: React.DragEvent<HTMLElement>) => {
      ev.stopPropagation()
      // Moveable, carrying data (Firefox cancels a drag that carries none), and pictured as the whole item.
      const dt = ev.dataTransfer
      if (dt) {
        dt.effectAllowed = 'move'
        dt.setData('text/plain', key)
        const r = ev.currentTarget.getBoundingClientRect()
        dt.setDragImage(ev.currentTarget, ev.clientX - r.left, ev.clientY - r.top)
      }
      drag.current = { key, from: day }
      setTimeout(() => { if (drag.current?.key === key) setDragging(key) }, 0)
    },
    onDragEnd: end,
  })

  /** Take a dragover or drop for this day and let it go no further. */
  const claim = (ev: React.DragEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move'
  }

  // A day that takes a drop. The item's own day claims the drag too, so nothing above acts on it, but says no.
  const dayDrop = (day: string) => ({
    onDragOver: (ev: React.DragEvent<HTMLElement>) => {
      const d = drag.current
      if (!d) return
      claim(ev)
      if (day === d.from) {
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'none'
        setOver(null)
        return
      }
      setOver(day)
    },
    onDragLeave: (ev: React.DragEvent<HTMLElement>) => {
      // Moving onto an item inside the day is not leaving it.
      if (ev.relatedTarget instanceof Node && ev.currentTarget.contains(ev.relatedTarget)) return
      if (overRef.current === day) setOver(null)
    },
    onDrop: (ev: React.DragEvent<HTMLElement>) => {
      const d = drag.current
      if (!d) return
      claim(ev)
      end()
      if (day !== d.from) commit(d.key, d.from, day, 'drag')
    },
  })

  /* ---- keyboard ---- */

  const onKey = (ev: React.KeyboardEvent<HTMLElement>, key: string, day: string) => {
    if (ev.target !== ev.currentTarget) return // a key meant for a control inside the item
    if (!byKey.get(key)) return
    if (!held || held.key !== key) {
      if (ev.key === 'Enter') {
        const root = ev.currentTarget.firstElementChild
        if (root instanceof HTMLElement && root.matches(ACTIONABLE)) { ev.preventDefault(); root.click() }
        return
      }
      if (ev.key !== ' ' || waiting(key)) return
      ev.preventDefault()
      setHeld({ key, from: day, to: day })
      setSaid(`Picked up ${nameOf(key)}, on ${dayName(day)}. Arrow keys move it a day or a week, Space puts it down, Escape puts it back.`)
      return
    }
    switch (ev.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        ev.preventDefault()
        const to = stepDay(targets, held.to, ev.key)
        if (!to) return
        refocus.current = { key }
        setHeld({ ...held, to })
        setSaid(to === held.from ? `${dayName(to)}, where it was.` : dayName(to))
        return
      }
      case ' ':
      case 'Enter': {
        ev.preventDefault()
        const h = held
        setHeld(null)
        commit(key, h.from, h.to, 'keyboard')
        return
      }
      case 'Escape':
        ev.preventDefault()
        ev.stopPropagation()
        refocus.current = { key }
        setHeld(null)
        setSaid(`${nameOf(key)} put back on ${dayName(held.from)}.`)
        return
      default:
    }
  }

  /* Tabbing away from a held item puts it back, into one of its own controls included. A blur with nowhere to go is
   * the item itself being redrawn on another day, and is ignored. */
  const onBlur = (ev: React.FocusEvent<HTMLElement>, key: string) => {
    if (ev.target !== ev.currentTarget) return
    if (!held || held.key !== key || !ev.relatedTarget) return
    const to = ev.relatedTarget as HTMLElement
    if (ev.currentTarget.contains(to)) {
      refocus.current = { key, inner: [...ev.currentTarget.querySelectorAll(FOCUSABLE)].indexOf(to) }
    }
    setHeld(null)
    setSaid(`${nameOf(key)} put back on ${dayName(held.from)}.`)
  }

  const big = fill ? 'min-[1200px]:h-full min-[1200px]:min-h-0' : ''
  return (
    <div data-slot="calendar" className={cn('flex min-w-0 flex-col gap-8', big, className)} {...rest}>
      {shown.map((ym) => {
        const [y, m] = ym.split('-').map(Number)
        const titleId = labelledBy ?? `${base}-${ym}`
        return (
          <section
            key={ym}
            data-slot="calendar-month"
            data-month={ym}
            aria-labelledby={titleId}
            className={cn('min-w-0', fill && 'min-[1200px]:flex min-[1200px]:flex-col', big)}
          >
            {!labelledBy && (
              <h2
                id={titleId}
                className="m-0 mb-2 font-heading text-base font-medium text-foreground"
              >
                {MONTHS[m - 1]} {y}
              </h2>
            )}
            {/* Fixed layout, so seven equal columns whatever is in them. The rules are each cell's right and bottom
                edge, with the table's own top and left, which keeps every line 1px where cells meet. */}
            <table
              data-slot="calendar-table"
              aria-labelledby={titleId}
              className={cn(
                'w-full table-fixed border-separate border-spacing-0 border-t border-l border-border',
                fill && 'min-[1200px]:h-full min-[1200px]:min-h-0 min-[1200px]:flex-[1_1_auto]',
              )}
            >
              <thead>
                <tr>
                  {WEEKDAYS.map((w) => (
                    <th
                      key={w}
                      scope="col"
                      abbr={w}
                      className="border-r border-b border-border px-1.5 py-1 text-left text-sm font-medium text-muted-foreground max-[600px]:px-0.5"
                    >
                      {w.slice(0, 3)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {monthWeeks(y, m - 1).map((week) => (
                  <tr key={week[0]} className={cn(fill && 'min-[1200px]:h-px')}>
                    {week.map((day) => {
                      const outside = day.slice(0, 7) !== ym
                      // A neighbour's day among several months: its items and drop are in its own month.
                      const bare = outside && !whole
                      const isToday = day === now && !bare
                      const list = bare ? [] : byDay.get(day) ?? []
                      const folds = list.length > limit
                      const open = folds && openDays.has(day)
                      const listId = `${base}-${day}`
                      // A folded day still draws an item it is holding, so one carried or dropped there is seen.
                      const drawn = folds && !open
                        ? list.filter((d, i) => i < limit || held?.key === getKey(d.item) || waiting(getKey(d.item)))
                        : list
                      const target = movable && !bare && (over === day || (held?.to === day && held.from !== day))
                      return (
                        <td
                          key={day}
                          data-slot="calendar-day"
                          data-day={day}
                          data-outside={outside ? '' : undefined}
                          data-today={isToday ? '' : undefined}
                          data-drop={target ? '' : undefined}
                          aria-current={isToday ? 'date' : undefined}
                          className={cn(
                            'h-32 min-w-0 border-r border-b border-border p-1.5 align-top [overflow-wrap:anywhere] max-[600px]:p-0.5',
                            outside ? 'bg-muted' : isToday ? 'bg-accent' : 'bg-card',
                            // Lit as a Column is when it takes a card, over today's fill.
                            'data-drop:bg-accent data-drop:outline-2 data-drop:-outline-offset-2 data-drop:outline-ring data-drop:outline-dashed',
                            fill && 'min-[1200px]:relative min-[1200px]:h-auto min-[1200px]:overflow-hidden',
                          )}
                          {...(movable && !bare ? dayDrop(day) : {})}
                        >
                          <time
                            dateTime={day}
                            className={cn(
                              'block text-sm leading-4 tabular-nums',
                              isToday ? 'font-bold text-foreground' : outside ? 'text-muted-foreground/60' : 'text-muted-foreground',
                            )}
                          >
                            {Number(day.slice(8))}
                          </time>
                          {list.length > 0 && (
                            <ul
                              id={folds ? listId : undefined}
                              data-slot="calendar-day-items"
                              className={cn(
                                'm-0 mt-1.5 flex list-none flex-col gap-1 p-0',
                                // The list scrolls, so it spans the cell and pads itself: items start under the day
                                // number and a focus ring is not cut off.
                                fill && 'min-[1200px]:absolute min-[1200px]:inset-[1.5rem_0_0] min-[1200px]:m-0 min-[1200px]:overflow-y-auto min-[1200px]:px-1.5 min-[1200px]:pt-1 min-[1200px]:pb-1',
                              )}
                            >
                              {drawn.map((d) => {
                                const key = getKey(d.item)
                                const ctx = { date: d.date, time: d.time, dragging: key === dragging, pending: waiting(key), held: held?.key === key }
                                if (!movable) return <li key={key}>{renderItem(d.item, ctx)}</li>
                                return (
                                  <li
                                    key={key}
                                    ref={(el) => { if (el) nodes.current.set(key, el); else nodes.current.delete(key) }}
                                    data-slot="calendar-item"
                                    data-calendar-item={key}
                                    data-dragging={ctx.dragging ? '' : undefined}
                                    data-held={ctx.held ? '' : undefined}
                                    className={cn(
                                      'relative rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid data-dragging:opacity-40',
                                      ctx.pending ? 'cursor-progress opacity-55' : 'cursor-grab active:cursor-grabbing',
                                      // Picked up from the keyboard: lifted, and outlined in the accent rather than the focus ring.
                                      ctx.held && 'bg-card shadow-popover outline-2 outline-offset-2 outline-border-accent outline-solid focus-visible:outline-border-accent',
                                    )}
                                    tabIndex={0}
                                    aria-describedby={hintId}
                                    aria-busy={ctx.pending || undefined}
                                    onKeyDown={(ev) => onKey(ev, key, d.date)}
                                    onBlur={(ev) => onBlur(ev, key)}
                                    {...(ctx.pending ? {} : itemDrag(key, d.date))}
                                  >
                                    {renderItem(d.item, ctx)}
                                  </li>
                                )
                              })}
                            </ul>
                          )}
                          {/* One button for both states, so focus stays on it when the list opens above it. */}
                          {folds && (
                            <button
                              type="button"
                              data-slot="calendar-more"
                              aria-expanded={open}
                              aria-controls={listId}
                              onClick={() => toggleDay(day)}
                              className="mt-1 block cursor-pointer rounded-sm [border:0] bg-transparent p-0 text-left [font-family:inherit] text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
                            >
                              {open ? 'Show fewer' : `See all (${list.length})`}
                            </button>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )
      })}
      {movable && (
        <>
          <span id={hintId} hidden>Space picks the item up. Arrow keys move it a day or a week, Space puts it down, Escape puts it back.</span>
          <div className="sr-only" role="status" aria-live="polite">{said}</div>
        </>
      )}
    </div>
  )
}

export { CalendarView, type CalendarViewItemContext }
