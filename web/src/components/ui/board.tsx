import * as React from 'react'
import { RiAddLine, RiArrowLeftDoubleLine, RiArrowRightDoubleLine } from '@remixicon/react'
import { cn } from '@/lib/utils'
import { Button } from '@tiagopedras/tenon/react'

/* A board of columns, each a stack of cards, that cards are dragged between.
 * It looks like the approved kanban (see the notice above BoardColumn): a column with its
 * stage's colour as a thick line down its left edge, a head with the name, a
 * count and a figure, and a button that folds it to a narrow rail. The drag
 * and keyboard engine is Binder's own, below.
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
 * The drag: the fade waits a tick for the browser's picture, the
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
  /** A figure at the head's right end, such as the column's total value. */
  extra?: React.ReactNode
  /** The line down the column's left edge, any CSS colour. */
  colour?: string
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
  /** Each column head gets a button that folds the column to a narrow rail. */
  foldable?: boolean
  /** Where the folded columns are kept, per device, as `<foldKey>.<column>`. Without it a fold lasts until the board
   * is drawn again. */
  foldKey?: string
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
  columns, items, getKey, getColumn, onMove, canDrop, renderCard, getTitle, onOpen, columnTitleAs = 'h2', foldable = false, foldKey, className, ...rest
}: BoardProps<T>) {
  const hintId = React.useId()
  const [dragging, setDragging] = React.useState<string | null>(null)
  const [over, setOverState] = React.useState<Over | null>(null)
  const [holdState, setHolds] = React.useState<Map<string, BoardHold>>(() => new Map())
  const [held, setHeld] = React.useState<Held | null>(null)
  const [said, setSaid] = React.useState('')
  const [folded, setFolded] = React.useState<Set<string>>(() => readFolds(foldKey, columns.map((c) => c.key)))
  // The fold button swaps for its opposite, so focus is put on the new one after the render that swapped them.
  const foldFocus = React.useRef<string | null>(null)
  const root = React.useRef<HTMLDivElement>(null)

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

  React.useLayoutEffect(() => {
    const key = foldFocus.current
    if (!key) return
    foldFocus.current = null
    const col = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-board-column]') ?? []).find((el) => el.dataset.boardColumn === key)
    col?.querySelector<HTMLElement>('[data-slot=board-fold]')?.focus()
  })

  const fold = (key: string) => {
    const next = new Set(folded)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setFolded(next)
    writeFold(foldKey, key, next.has(key))
    foldFocus.current = key
  }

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
      ref={root}
      data-slot="board"
      className={cn(
        'flex min-h-[calc(100dvh-10rem)] items-stretch gap-3 overflow-x-auto pb-2 max-md:snap-x max-md:snap-mandatory max-md:overscroll-x-contain',
        className,
      )}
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
            extra={col.extra}
            colour={col.colour}
            muted={col.muted}
            footer={col.footer}
            drop={drop}
            // A card carried from the keyboard opens a folded column while it is over it, so it stays in sight.
            folded={foldable && folded.has(col.key) && !k}
            onFold={foldable ? () => fold(col.key) : undefined}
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
                    'relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background data-dragging:opacity-40',
                    !ctx.pending && 'cursor-grab active:cursor-grabbing',
                    ctx.pending && 'cursor-progress opacity-55',
                    // Picked up from the keyboard: lifted, and ringed in the text colour rather than the focus ring.
                    ctx.held && 'shadow-lg ring-2 ring-foreground ring-offset-1 ring-offset-background focus-visible:ring-foreground',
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
            }) : (
              <div data-slot="board-empty" className="pointer-events-none flex h-12 items-center justify-center rounded-sm border border-dashed border-border/60 text-xs text-muted-foreground">
                {col.empty ?? 'Nothing here'}
              </div>
            )}
          </BoardColumn>
        )
      })}
      <span id={hintId} hidden>Space picks the card up. Arrow keys move it, Space puts it down, Escape puts it back.</span>
      <div className="sr-only" role="status" aria-live="polite">{said}</div>
    </div>
  )
}

/* ---- folds, kept per device when the board has a key ---- */

function readFolds(foldKey: string | undefined, keys: string[]): Set<string> {
  const out = new Set<string>()
  if (!foldKey) return out
  for (const k of keys) {
    try {
      if (localStorage.getItem(`${foldKey}.${k}`) === 'folded') out.add(k)
    } catch {
      // Storage can be off (a private window); every column starts open.
    }
  }
  return out
}

function writeFold(foldKey: string | undefined, key: string, isFolded: boolean) {
  if (!foldKey) return
  try {
    if (isFolded) localStorage.setItem(`${foldKey}.${key}`, 'folded')
    else localStorage.removeItem(`${foldKey}.${key}`)
  } catch {
    // The column still folds, it just isn't remembered.
  }
}

interface BoardColumnProps extends Omit<React.ComponentProps<'section'>, 'title'> {
  title: React.ReactNode
  titleAs?: 'h2' | 'h3'
  count?: React.ReactNode
  extra?: React.ReactNode
  colour?: string
  muted?: boolean
  footer?: React.ReactNode
  /** Lights the body while a card is over it: 'accept' in the ring colour, 'deny' in the destructive colour. */
  drop?: 'accept' | 'deny'
  /** Drawn as a narrow rail: its name on its side and its count. Still a place to drop a card. */
  folded?: boolean
  /** The fold button. Without it the column cannot fold. */
  onFold?: () => void
  bodyProps?: React.HTMLAttributes<HTMLDivElement>
}

/** The word after a column's count, for a theme that shows it. */
const countUnit = (count: React.ReactNode) => (typeof count === 'number' ? (count === 1 ? 'item' : 'items') : undefined)

/*! The board's columns, column head, folded rail and card shell are drawn after @ilinxa/kanban-board 0.6.1
 * (github.com/ilinxa/pro-ui), whose licence follows and is also in board.LICENSE beside this file.
 *
 * @license MIT
 * Copyright (c) 2026 Ilinxa
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
/** One column: 320px wide (the screen less 32px on a phone), the colour's line down its left edge, its head the
 * stage, its body the cards, and a footer under the body. Folded, it is a 40px rail. */
function BoardColumn({
  title, titleAs: Title = 'h2', count, extra, colour, muted, footer, drop, folded, onFold, bodyProps, className, style, children, ...props
}: BoardColumnProps) {
  const name = typeof title === 'string' ? title : undefined
  const fill = cn(
    drop === 'accept' && 'bg-accent/40 ring-1 ring-ring/30',
    drop === 'deny' && 'bg-destructive/10 ring-1 ring-destructive/40',
  )
  // --column-colour is the same colour for a theme that marks the column another way.
  const line = colour ? ({ borderInlineStartColor: colour, '--column-colour': colour, ...style } as React.CSSProperties) : style
  if (folded) {
    return (
      <section
        data-slot="board-column"
        data-drop={drop}
        data-folded=""
        style={line}
        className={cn('flex w-10 shrink-0 flex-col rounded-md border border-s-2 border-border bg-card/50 max-md:snap-start', className)}
        {...props}
      >
        <div
          {...bodyProps}
          data-slot="board-column-body"
          className={cn('flex flex-1 flex-col items-center justify-between gap-2 rounded-md py-2', fill, bodyProps?.className)}
        >
          <Button data-slot="board-fold" type="button" variant="ghost" size="icon" className="size-6" onClick={onFold}
            aria-label={name ? `Expand column ${name}` : 'Expand column'}>
            <RiArrowRightDoubleLine className="size-3.5" />
          </Button>
          <Title className={cn('m-0 text-xs font-medium [transform:rotate(180deg)] [writing-mode:vertical-rl]', muted ? 'text-muted-foreground' : 'text-foreground')}>
            {title}
          </Title>
          {count != null && <span data-slot="board-count" data-count-unit={countUnit(count)} className="text-[10px] text-muted-foreground tabular-nums">{count}</span>}
        </div>
      </section>
    )
  }
  return (
    <section
      data-slot="board-column"
      data-drop={drop}
      style={line}
      className={cn(
        'flex w-80 shrink-0 flex-col rounded-md border-y border-s-4 border-e border-border bg-card/40 max-md:w-[calc(100%-2rem)] max-md:snap-start',
        className,
      )}
      {...props}
    >
      <div data-slot="board-column-head" className="flex items-center gap-1 px-2.5 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Title className={cn('m-0 truncate text-sm font-medium', muted ? 'text-muted-foreground' : 'text-foreground')}>{title}</Title>
          {count != null && (
            <span data-slot="board-count" data-count-unit={countUnit(count)} className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">{count}</span>
          )}
          {extra != null && <span data-slot="board-total" className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{extra}</span>}
        </div>
        {onFold && (
          <Button data-slot="board-fold" type="button" variant="ghost" size="icon" className="size-6 shrink-0" onClick={onFold}
            aria-label={name ? `Collapse column ${name}` : 'Collapse column'}>
            <RiArrowLeftDoubleLine className="size-3.5" />
          </Button>
        )}
      </div>
      <div
        {...bodyProps}
        data-slot="board-column-body"
        className={cn('mx-1.5 mb-1.5 flex min-h-12 flex-1 flex-col gap-2 rounded-sm p-1.5 transition-colors', fill, bodyProps?.className)}
      >
        {children}
      </div>
      {footer ? <div data-slot="board-column-footer" className="border-t border-border/60 px-1.5 py-1.5">{footer}</div> : null}
    </section>
  )
}

/** The button at the foot of a column that adds to it: a quiet, full-width ghost button with a plus. */
function ColumnAdd({ className, children, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="ghost"
      data-slot="column-add"
      className={cn('h-8 w-full justify-start text-xs text-muted-foreground hover:text-foreground', className)}
      {...props}
    >
      <RiAddLine aria-hidden="true" className="size-3.5" />
      {children}
    </Button>
  )
}

export { Board, BoardColumn, ColumnAdd, type BoardMove, type BoardColumnConfig, type BoardCardContext }
