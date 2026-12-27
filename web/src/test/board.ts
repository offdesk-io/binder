import { createEvent, fireEvent } from '@testing-library/react'
import { vi } from 'vitest'

/** jsdom lays nothing out, so each card and ghost is 40px high with 10 between, in a body from 100 to 500. */
export const TOP = 100
export function layOut() {
  const box = (top: number, height: number) => ({ x: 0, y: top, left: 0, right: 300, width: 300, top, height, bottom: top + height, toJSON() {} })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('[data-slot=board-column-body]')) return box(TOP, 400)
    if (!this.matches('[data-slot=board-item], [data-slot=drop-ghost]')) return box(0, 700)
    // The dragged card is hidden behind a ghost in its own place.
    const drawn = [...this.parentElement!.children].filter((el) => !el.previousElementSibling?.hasAttribute('data-own'))
    return box(TOP + drawn.indexOf(this) * 50, 40)
  })
}

/** Drags over, or drops on, an element at a height. */
export const send = (what: 'dragOver' | 'drop', on: Element, y: number) => {
  const e = createEvent[what](on, { dataTransfer: { setData() {}, setDragImage() {}, effectAllowed: '', dropEffect: '' } })
  Object.defineProperty(e, 'clientY', { value: y })
  fireEvent(on, e)
}
