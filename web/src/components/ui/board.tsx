import * as React from 'react'
import { cn } from '@/lib/utils'
import { Panel, PanelAction, PanelContent, PanelCount, PanelHeader, PanelTitle } from '@/components/ui/panel'
import { EmptyNote } from '@/components/ui/empty-note'

/* A board of columns, each a stack of cards, that cards are dragged between:
 * Tenon's BoardView with the parts Binder's pipeline uses, drawn with Panel.
 * The board never reorders inside a column: a drop goes last and the app's
 * sort places it, and a drop back into its own column does nothing.
 *
 * The app answers every drop. `canDrop` is asked while the card is still in
 * the air, so a column that will refuse it says so before it lands. `onMove`
 * answers the drop itself: true or nothing keeps it, false puts it back, and
 * a promise holds the card where it was dropped, faded, until it settles.
 * The board never moves an item itself. It draws the app's `items`, plus the
 * cards it is holding: one waiting for an answer, or one the app has said yes
 * to and not yet moved in its items, which would otherwise snap back for a
 * render and then jump. A hold lets go once the items show the move.
 *
 * The drag, as Tenon's: the fade waits a tick for the browser's picture, the
 * picture is the whole card, the column body claims the drop so nothing above
 * handles it twice, and the drop is the real end of the drag, since a card
 * redrawn in another column may never get its dragend.
 *
 * Space picks a focused card up, Left and Right carry it between columns,
 * Space or Enter puts it down through the same `onMove`, and Escape puts it
 * back. A live region says each step aloud. Tab goes to the card, then to
 * each link or button inside it. A card whose own root is focusable leaves
 * the tab order, since the wrapper already is that card; Enter on the wrapper
 * calls onOpen.
 *
 * Below 768px the columns still sit side by side, one to a screen with the
 * edge of the next showing, and the board snaps to a column as it scrolls. */

interface BoardColumnConfig {
  key: string
  label: React.ReactNode
  /** Undefined counts the cards in it; null draws no count. */
  count?: React.ReactNode
  /** A quieter head, for a column that is finished or parked. */
  muted?: boolean
  footer?: React.ReactNode
  /** What the column says when nothing is in it. */
  empty?: React.ReactNode
}

interface BoardMove<T> {
  item: T
  key: string
  from: string
  to: string
  /** The key of the card it now sits just before in `to`, or null for last. */
  before: string | null
  /** Its position in `to` once moved, counting from 0. */
  index: number
  via: 'drag' | 'keyboard'
}

/** True or nothing keeps the move, false puts the card back, and a promise holds it where it was dropped until it
 * settles. A rejected promise is a no. */
type BoardMoveAnswer = boolean | void | Promise<boolean | void>

interface BoardCardContext {
  column: string
  /** Being dragged, so drawn faded. */
  dragging: boolean
  /** Dropped and waiting on the app's answer. */
  pending: boolean
  /** Picked up from the keyboard. */
  held: boolean
}

interface BoardProps<T> extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  columns: BoardColumnConfig[]
  /** In the order each column shows them. An item whose column is not in `columns` is not drawn. */
  items: T[]
  getKey: (item: T) => string
  getColumn: (item: T) => string
  onMove: (move: BoardMove<T>) => BoardMoveAnswer
  /** Asked while a card is over a column. False draws the deny state and the drop does nothing. */
  canDrop?: (item: T, to: string, from: string) => boolean
  renderCard: (item: T, ctx: BoardCardContext) => React.ReactNode
  /** The name a screen reader hears for a card. Without it, the card's key. */
  getTitle?: (item: T) => string
  /** Enter on a focused card. */
  onOpen?: (item: T) => void
  /** The column titles' element. h2 for a board that is the page's content. */
  columnTitleAs?: 'h2' | 'h3'
}

/* ---- bookkeeping that needs no React ---- */

/** A card the board keeps where it was dropped. Unsettled, it is waiting on the app's answer and drawn faded.
 * Settled, the app has said yes and the board keeps it in place until the app's items catch up. */
interface BoardHold {
  to: string
  index: number
  settled: boolean
  via: 'drag' | 'keyboard'
  /** The card's column in the app's items when it was dropped. */
  was: string
}

/** Whether a hold still has work to do: an unsettled one always has, a settled one until the items move the card
 * out of the column it was in. It compares columns, never the array, so a caller that builds a new array of the same
 * items every render does not let the card go early. A card that has left the items takes its hold with it. */
function holdStands<T>(key: string, hold: BoardHold, items: T[], getKey: (i: T) => string, getColumn: (i: T) => string) {
  if (!hold.settled) return true
  const item = items.find((i) => getKey(i) === key)
  return item !== undefined && getColumn(item) === hold.was
}

type Place = { to: string; index: number }
type Held = Place & { key: string; from: string }
type Over = { column: string; allowed: boolean }

/** Lay the items into their columns, then put each card the board is holding where it is held. */
function lay<T>(
  columns: BoardColumnConfig[], items: T[], getKey: (i: T) => string, getColumn: (i: T) => string, holds: Map<string, Place>,
): Map<string, T[]> {
  const out = new Map<string, T[]>(columns.map((c) => [c.key, []]))
  const moved: [T, Place][] = []
  for (const item of items) {
    const h = holds.get(getKey(item))
    if (h && out.has(h.to)) moved.push([item, h])
    else out.get(getColumn(item))?.push(item)
  }
  for (const [item, h] of moved) {
    const list = out.get(h.to)!
    list.splice(Math.max(0, Math.min(h.index, list.length)), 0, item)
  }
  return out
}

const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, iframe, [contenteditable=""], [contenteditable="true"], [tabindex]'

const isPromise = (v: unknown): v is Promise<boolean | void> => !!v && typeof (v as Promise<unknown>).then === 'function'

/** Take a dragover or drop for this column and let it go no further. */
function claim(ev: React.DragEvent) {
  ev.preventDefault()
  ev.stopPropagation()
  if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move'
}

function Board<T>({
  columns, items, getKey, getColumn, onMove, canDrop, renderCard, getTitle, onOpen, columnTitleAs = 'h2', className, ...rest
}: BoardProps<T>) {
  const hintId = React.useId()
  const [dragging, setDragging] = React.useState<string | null>(null)
  const [over, setOverState] = React.useState<Over | null>(null)
  const [holdState, setHolds] = React.useState<Map<string, BoardHold>>(() => new Map())
  const [held, setHeld] = React.useState<Held | null>(null)
  const [said, setSaid] = React.useState('')

  // Refs beside the state: the handlers need the drag at once, and `dragging` is held back a tick on purpose.
  const drag = React.useRef<{ key: string; from: string } | null>(null)
  const overRef = React.useRef<Over | null>(null)
  const nodes = React.useRef(new Map<string, HTMLElement>())
  // A card moved into another column is a new element there, so focus is put back on it by key after the render
  // that moved it: on the card, or on the nth focusable thing inside it when the focus was heading there.
  const refocus = React.useRef<{ key: string; inner?: number } | null>(null)

  // Holds the items have caught up with are dropped here, as the render reads them, and cleared from state below.
  const stale: string[] = []
  const pending = new Map<string, BoardHold>()
  holdState.forEach((h, key) => {
    if (holdStands(key, h, items, getKey, getColumn)) pending.set(key, h)
    else stale.push(key)
  })
  const waiting = (key: string) => pending.get(key)?.settled === false
  const holds = new Map<string, Place>(pending)
  if (held) holds.set(held.key, held)
  const placed = lay(columns, items, getKey, getColumn, holds)
  const byKey = new Map(items.map((i) => [getKey(i), i]))

  const nameOf = (key: string) => {
    const item = byKey.get(key)
    return item && getTitle ? getTitle(item) : key
  }
  const labelOf = (col: string) => {
    const l = columns.find((c) => c.key === col)?.label
    return typeof l === 'string' || typeof l === 'number' ? String(l) : col
  }
  /** The column's cards, without `skip`. */
  const others = (col: string, skip: string) => (placed.get(col) ?? []).filter((i) => getKey(i) !== skip)
  const allowed = (key: string, from: string, to: string) => {
    const item = byKey.get(key)
    return !!item && (!canDrop || to === from || canDrop(item, to, from))
  }

  // Checked again rather than deleted by key, so a hold made for the same card since this render stays.
  const staleKey = stale.join('\u0000')
  React.useEffect(() => {
    if (!staleKey) return
    setHolds((prev) => {
      const next = [...prev].filter(([k, h]) => holdStands(k, h, items, getKey, getColumn))
      return next.length === prev.size ? prev : new Map(next)
    })
  }, [staleKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // A card whose root is focusable would be a second stop on the same card, so the root leaves the tab order; the
  // controls inside it keep theirs. Run when the cards change, not on every render.
  const cardSig = [...placed].map(([c, l]) => `${c}:${l.map(getKey).join(',')}`).join('|')
  React.useEffect(() => {
    nodes.current.forEach((el) => {
      const root = el.firstElementChild
      if (root instanceof HTMLElement && root.matches(FOCUSABLE) && root.getAttribute('tabindex') !== '-1') {
        root.setAttribute('tabindex', '-1')
      }
    })
  }, [cardSig])

  // Focus goes back to a card a key just moved, which is a new element if it changed column.
  React.useLayoutEffect(() => {
    const r = refocus.current
    if (!r) return
    const card = nodes.current.get(r.key)
    if (!card || !card.isConnected) return
    const el = r.inner == null ? card : card.querySelectorAll<HTMLElement>(FOCUSABLE)[r.inner] ?? card
    if (document.activeElement !== el) el.focus()
    refocus.current = null
  })

  const setOver = (o: Over | null) => {
    const a = overRef.current
    if (a === o || (a && o && a.column === o.column && a.allowed === o.allowed)) return
    overRef.current = o
    setOverState(o)
  }

  const end = () => {
    drag.current = null
    overRef.current = null
    setDragging(null)
    setOverState(null)
  }

  const commit = (key: string, from: string, to: string, index: number, via: BoardMove<T>['via']) => {
    const item = byKey.get(key)
    if (!item) return
    const list = others(to, key)
    const at = Math.max(0, Math.min(index, list.length))
    const now = (placed.get(from) ?? []).findIndex((i) => getKey(i) === key)
    if (to === from && at === now) {
      if (via === 'keyboard') setSaid(`${nameOf(key)} stayed in ${labelOf(from)}.`)
      return
    }
    const before = list[at] ? getKey(list[at]) : null
    let answer: BoardMoveAnswer
    try {
      answer = onMove({ item, key, from, to, before, index: at, via })
    } catch {
      answer = false
    }
    if (answer === false) {
      if (via === 'keyboard') refocus.current = { key }
      setSaid(`${nameOf(key)} stayed in ${labelOf(from)}.`)
      return
    }
    // What the app's items said before the move, which is what a hold waits to see change.
    const hold: BoardHold = { to, index: at, settled: !isPromise(answer), via, was: getColumn(item) }
    setHolds((prev) => new Map(prev).set(key, hold))
    if (via === 'keyboard') refocus.current = { key }
    if (!isPromise(answer)) {
      setSaid(`${nameOf(key)} moved to ${labelOf(to)}.`)
      return
    }
    setSaid(`${nameOf(key)} dropped on ${labelOf(to)}, waiting.`)
    const done = (ok: boolean) => {
      setHolds((prev) => {
        if (prev.get(key) !== hold) return prev // moved again since
        const next = new Map(prev)
        if (ok) next.set(key, { ...hold, settled: true })
        else next.delete(key)
        return next
      })
      if (via === 'keyboard') refocus.current = { key }
      setSaid(ok ? `${nameOf(key)} moved to ${labelOf(to)}.` : `${nameOf(key)} went back to ${labelOf(from)}.`)
    }
    answer.then((ok) => done(ok !== false), () => done(false))
  }

  /* ---- pointer drag ---- */

  const cardDrag = (key: string, col: string) => ({
    draggable: true as const,
    onDragStart: (ev: React.DragEvent<HTMLElement>) => {
      ev.stopPropagation()
      // Moveable, carrying data (Firefox cancels a drag that carries none), and pictured as the whole card, held
      // where the pointer picked it up.
      const dt = ev.dataTransfer
      if (dt) {
        dt.effectAllowed = 'move'
        dt.setData('text/plain', key)
        const r = ev.currentTarget.getBoundingClientRect()
        dt.setDragImage(ev.currentTarget, ev.clientX - r.left, ev.clientY - r.top)
      }
      drag.current = { key, from: col }
      // The browser takes its picture just after dragstart returns, so the fade waits a tick.
      setTimeout(() => { if (drag.current?.key === key) setDragging(key) }, 0)
    },
    onDragEnd: end,
  })

  const bodyDrop = (col: string) => ({
    onDragOver: (ev: React.DragEvent<HTMLElement>) => {
      const d = drag.current
      if (!d) return
      claim(ev)
      const ok = allowed(d.key, d.from, col) && col !== d.from
      if (!ok && ev.dataTransfer) ev.dataTransfer.dropEffect = 'none'
      setOver({ column: col, allowed: ok })
    },
    onDragLeave: (ev: React.DragEvent<HTMLElement>) => {
      // Moving onto a card inside the body is not leaving it.
      if (ev.relatedTarget instanceof Node && ev.currentTarget.contains(ev.relatedTarget)) return
      if (overRef.current?.column === col) setOver(null)
    },
    onDrop: (ev: React.DragEvent<HTMLElement>) => {
      const d = drag.current
      if (!d) return
      claim(ev)
      const o = overRef.current
      end()
      if (o && o.column === col && o.allowed) commit(d.key, d.from, col, others(col, d.key).length, 'drag')
    },
  })

  /* ---- keyboard ---- */

  const position = (key: string, col: string, index: number) => `${labelOf(col)}, ${index + 1} of ${others(col, key).length + 1}`

  const onKey = (ev: React.KeyboardEvent<HTMLElement>, key: string, col: string) => {
    if (ev.target !== ev.currentTarget) return // a key meant for a control inside the card
    const item = byKey.get(key)
    if (!item) return
    if (!held || held.key !== key) {
      if (ev.key === 'Enter') {
        if (onOpen) { ev.preventDefault(); onOpen(item) }
        return
      }
      if (ev.key !== ' ' || waiting(key)) return
      ev.preventDefault()
      const index = (placed.get(col) ?? []).findIndex((i) => getKey(i) === key)
      setHeld({ key, from: col, to: col, index })
      setSaid(`Picked up ${nameOf(key)}. ${position(key, col, index)}. Arrow keys move it, Space puts it down, Escape puts it back.`)
      return
    }
    const keys = columns.map((c) => c.key)
    switch (ev.key) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        ev.preventDefault()
        const to = keys[keys.indexOf(held.to) + (ev.key === 'ArrowLeft' ? -1 : 1)]
        if (!to) return
        const index = to === held.from ? (placed.get(held.from) ?? []).findIndex((i) => getKey(i) === key) : others(to, key).length
        refocus.current = { key }
        setHeld({ ...held, to, index: Math.max(0, index) })
        setSaid(!allowed(key, held.from, to) ? `${labelOf(to)} does not take ${nameOf(key)}.` : position(key, to, Math.max(0, index)))
        return
      }
      case 'ArrowUp':
      case 'ArrowDown':
        // Nothing reorders inside a column; the keys are only kept from scrolling the page under a held card.
        ev.preventDefault()
        return
      case ' ':
      case 'Enter': {
        ev.preventDefault()
        if (!allowed(key, held.from, held.to)) { setSaid(`${labelOf(held.to)} does not take ${nameOf(key)}.`); return }
        const h = held
        setHeld(null)
        refocus.current = { key }
        if (h.to === h.from) { setSaid(`${nameOf(key)} stayed in ${labelOf(h.from)}.`); return }
        commit(key, h.from, h.to, h.index, 'keyboard')
        return
      }
      case 'Escape':
        ev.preventDefault()
        ev.stopPropagation()
        refocus.current = { key }
        setHeld(null)
        setSaid(`${nameOf(key)} put back in ${labelOf(held.from)}.`)
        return
      default:
    }
  }

  /* Tabbing away from a held card puts it back, into one of its own controls included, since the keys only move it
   * from the card. A blur with nowhere to go is the card itself being moved to another column, and is ignored. */
  const onBlur = (ev: React.FocusEvent<HTMLElement>, key: string) => {
    if (ev.target !== ev.currentTarget) return
    if (!held || held.key !== key || !ev.relatedTarget) return
    const to = ev.relatedTarget as HTMLElement
    if (ev.currentTarget.contains(to)) {
      refocus.current = { key, inner: [...ev.currentTarget.querySelectorAll(FOCUSABLE)].indexOf(to) }
    }
    setHeld(null)
    setSaid(`${nameOf(key)} put back in ${labelOf(held.from)}.`)
  }

  return (
    <div
      data-slot="board"
      className={cn('flex items-start gap-4 overflow-x-auto pb-2 max-md:snap-x max-md:snap-mandatory max-md:overscroll-x-contain', className)}
      {...rest}
    >
      {columns.map((col) => {
        const list = placed.get(col.key) ?? []
        const k = held?.to === col.key ? held : null
        let drop: 'accept' | 'deny' | undefined
        if (over?.column === col.key && drag.current) {
          drop = drag.current.from === col.key ? undefined : over.allowed ? 'accept' : 'deny'
        } else if (k && k.to !== k.from) {
          drop = allowed(k.key, k.from, col.key) ? 'accept' : 'deny'
        }
        return (
          <BoardColumn
            key={col.key}
            title={col.label}
            titleAs={columnTitleAs}
            count={col.count === undefined ? list.length : col.count}
            muted={col.muted}
            footer={col.footer}
            drop={drop}
            data-board-column={col.key}
            bodyProps={{ role: list.length ? 'list' : undefined, ...bodyDrop(col.key) }}
          >
            {list.length ? list.map((item) => {
              const key = getKey(item)
              const ctx: BoardCardContext = { column: col.key, dragging: key === dragging, pending: waiting(key), held: held?.key === key }
              return (
                <div
                  key={key}
                  ref={(el) => { if (el) nodes.current.set(key, el); else nodes.current.delete(key) }}
                  data-slot="board-item"
                  data-board-item={key}
                  data-dragging={ctx.dragging ? '' : undefined}
                  data-held={ctx.held ? '' : undefined}
                  className={cn(
                    'relative rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid data-dragging:opacity-40',
                    !ctx.pending && 'cursor-grab active:cursor-grabbing',
                    ctx.pending && 'cursor-progress opacity-55',
                    // Picked up from the keyboard: lifted, and outlined in the accent rather than the focus ring.
                    ctx.held && 'shadow-popover outline-2 outline-offset-2 outline-border-accent outline-solid focus-visible:outline-border-accent',
                  )}
                  role="listitem"
                  tabIndex={0}
                  aria-describedby={hintId}
                  aria-busy={ctx.pending || undefined}
                  onKeyDown={(ev) => onKey(ev, key, col.key)}
                  onBlur={(ev) => onBlur(ev, key)}
                  {...(ctx.pending ? {} : cardDrag(key, col.key))}
                >
                  {renderCard(item, ctx)}
                </div>
              )
            }) : <EmptyNote>{col.empty ?? 'Nothing here'}</EmptyNote>}
          </BoardColumn>
        )
      })}
      <span id={hintId} hidden>Space picks the card up. Arrow keys move it, Space puts it down, Escape puts it back.</span>
      <div className="sr-only" role="status" aria-live="polite">{said}</div>
    </div>
  )
}

interface BoardColumnProps extends Omit<React.ComponentProps<'section'>, 'title'> {
  title: React.ReactNode
  titleAs?: 'h2' | 'h3'
  count?: React.ReactNode
  muted?: boolean
  footer?: React.ReactNode
  /** Lights the body while a card is over it: 'accept' in the accent, 'deny' in the error colour. */
  drop?: 'accept' | 'deny'
  bodyProps?: React.HTMLAttributes<HTMLDivElement>
}

/** One column: a Panel 288px wide (the screen less 32px on a phone), its head the stage, its body the cards, and a
 * footer under the body. */
function BoardColumn({ title, titleAs, count, muted, footer, drop, bodyProps, className, children, ...props }: BoardColumnProps) {
  return (
    <Panel
      data-slot="board-column"
      data-drop={drop}
      className={cn(
        'min-w-0 flex-[0_0_calc(var(--tenon-dimension-1400)*2+var(--tenon-dimension-800))] max-md:basis-[calc(100%-var(--tenon-dimension-400))] max-md:snap-start',
        className,
      )}
      {...props}
    >
      <PanelHeader className={cn(muted && 'text-faint-foreground')}>
        <PanelTitle as={titleAs}>{title}</PanelTitle>
        {count != null && <PanelAction><PanelCount className="font-semibold">{count}</PanelCount></PanelAction>}
      </PanelHeader>
      <PanelContent
        {...bodyProps}
        data-slot="board-column-body"
        className={cn(
          // The outline sits on the body, flush with the column's wall, its radius the column's less its border.
          drop && 'rounded-[calc(var(--tenon-radius-lg)-1px)] outline-2 -outline-offset-1 outline-dashed',
          drop === 'accept' && 'bg-[color-mix(in_srgb,var(--tenon-stroke-accent)_7%,transparent)] outline-border-accent',
          drop === 'deny' && 'bg-[color-mix(in_srgb,var(--tenon-text-error)_7%,transparent)] outline-error-text',
          bodyProps?.className,
        )}
      >
        {children}
      </PanelContent>
      {footer ? <div data-slot="board-column-footer" className="px-2 pb-2.5">{footer}</div> : null}
    </Panel>
  )
}

/** The button at the foot of a column that adds to it: full width, dashed and faint, so it reads as a place a card
 * would go rather than one more card. */
function ColumnAdd({ className, type = 'button', children, ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      type={type}
      data-slot="column-add"
      className={cn(
        'box-border flex w-full cursor-pointer items-center justify-center gap-1 rounded-md border border-dashed border-border bg-transparent p-1.5',
        'font-label text-label text-faint-foreground transition-[color,border-color] duration-120 ease-[ease]',
        'hover:border-faint-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring focus-visible:outline-solid',
        'disabled:cursor-default disabled:border-subtle disabled:text-faint-foreground',
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="text-[length:var(--tenon-text-body-size)] leading-none">+</span>
      {children}
    </button>
  )
}

export { Board, BoardColumn, ColumnAdd, type BoardMove, type BoardColumnConfig, type BoardCardContext }
