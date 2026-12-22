import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react'

/* Dragging the sheet's left edge to make it wider, as the earlier drawer did,
 * with the width remembered across reloads.
 *
 * Plain event handlers rather than hooks. While the pointer is down the
 * width is written straight onto the panel as --sheet-width: React keeps the
 * panel from one render to the next and only writes the style when its own
 * value changes, so a render mid-drag does not snap it back. The handle's
 * aria-valuenow is the width the reader chose, and the handlers read it back
 * from there.
 *
 * What is chosen and what is drawn are two numbers. A drag records the width
 * asked for, between `min` and `max`; the panel's class then fits that to the
 * window, so a narrow window never quietly overwrites the chosen width. */

export interface SheetResize {
  min: number
  max: number
  /** What double-click or Enter puts it back to. */
  reset: number
  storageKey?: string
  onChange?: (width: number) => void
}

/** Arrow keys move it this far; with Shift, four times as far. */
export const RESIZE_STEP = 16

export const clampWidth = (px: number, min: number, max: number) =>
  Math.round(Math.min(Math.max(px, min), Math.max(min, max)))

/** The width kept under `key`, or undefined when there is none or no storage. */
export function storedWidth(key: string | undefined): number | undefined {
  if (!key) return undefined
  try {
    const n = parseInt(globalThis.localStorage?.getItem(key) ?? '', 10)
    return n > 0 ? n : undefined
  } catch {
    return undefined
  }
}

function keep(key: string | undefined, px: number) {
  if (!key) return
  try { globalThis.localStorage?.setItem(key, String(px)) } catch { /* private mode, or no storage */ }
}

/* Draws a width on the panel and the handle, and, once it is settled, keeps it and says so. */
function apply(grip: HTMLElement, px: number, o: SheetResize, settled: boolean) {
  const width = clampWidth(px, o.min, o.max)
  grip.parentElement?.style.setProperty('--sheet-width', `${width}px`)
  grip.setAttribute('aria-valuenow', String(width))
  if (settled) {
    keep(o.storageKey, width)
    o.onChange?.(width)
  }
  return width
}

const current = (grip: HTMLElement, o: SheetResize) => {
  const n = Number(grip.getAttribute('aria-valuenow'))
  return Number.isFinite(n) && n > 0 ? n : o.reset
}

/* The drag under way, if any: there is one pointer, so at most one. */
let live: (() => void) | null = null

/** Ends a drag under way without keeping its width: the sheet calls it as it closes, so Escape mid-drag leaves no
 * resize cursor on the page. */
export function endResize() {
  live?.()
}

export function gripHandlers(o: SheetResize) {
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0) return
      e.preventDefault()
      const grip = e.currentTarget
      const panel = grip.parentElement
      if (!panel) return
      grip.setPointerCapture?.(e.pointerId)
      grip.dataset.active = ''
      // While the edge is dragged the pointer keeps its resize cursor over the page, and selects no text on its way.
      const body = document.body.style
      const was = { cursor: body.cursor, userSelect: body.userSelect }
      body.cursor = 'col-resize'
      body.userSelect = 'none'
      const from = current(grip, o)
      let last = from
      /* On the document rather than the handle, so a release still ends the drag when the handle has gone from the
       * page under it. */
      const end = () => {
        document.removeEventListener('pointermove', move)
        document.removeEventListener('pointerup', up)
        document.removeEventListener('pointercancel', up)
        delete grip.dataset.active
        body.cursor = was.cursor
        body.userSelect = was.userSelect
        if (live === end) live = null
      }
      /* The panel's right edge is the window's, so the width is the distance from it to the pointer. A sheet shut
       * mid-drag ends it and keeps nothing. */
      const move = (ev: globalThis.PointerEvent) => {
        if (!grip.isConnected) { end(); return }
        last = apply(grip, panel.getBoundingClientRect().right - ev.clientX, o, false)
      }
      const up = () => {
        end()
        // A press that never moved the edge changes nothing, and says nothing.
        if (last !== from && grip.isConnected) apply(grip, last, o, true)
      }
      live?.()
      live = end
      document.addEventListener('pointermove', move)
      document.addEventListener('pointerup', up)
      document.addEventListener('pointercancel', up)
    },
    onDoubleClick(e: MouseEvent<HTMLElement>) {
      apply(e.currentTarget, o.reset, o, true)
    },
    /* The handle sits on the panel's left edge, so Left moves it left and makes the panel wider, as the
     * window-splitter pattern has it. */
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      const grip = e.currentTarget
      const step = e.shiftKey ? RESIZE_STEP * 4 : RESIZE_STEP
      const now = current(grip, o)
      const next =
        e.key === 'ArrowLeft' ? now + step
          : e.key === 'ArrowRight' ? now - step
            : e.key === 'Home' ? o.min
              : e.key === 'End' ? o.max
                : e.key === 'Enter' ? o.reset
                  : null
      if (next === null) return
      e.preventDefault()
      apply(grip, next, o, true)
    },
  }
}
