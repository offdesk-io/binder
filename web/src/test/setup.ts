import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  // Choices kept per device, such as the owner filter, never reach the next test.
  localStorage.clear()
})

// jsdom has no matchMedia. Every test sees the desktop layout unless it stubs this.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}

// jsdom has no ResizeObserver, which Radix's Slider and Base UI's popups measure with.
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

// jsdom has no scrollIntoView, which cmdk calls to keep the chosen row in view.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}

// Base UI opens a menu clicked with a mouse on the next animation frame. jsdom's frames are 16ms apart, longer than
// user-event's pause after a click, so frames run on the next task here instead.
window.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0) as unknown as number
window.cancelAnimationFrame = (id: number) => clearTimeout(id)

// jsdom has no PointerEvent, which Base UI's Checkbox builds when it is clicked. A MouseEvent carries what it reads.
if (!window.PointerEvent) {
  window.PointerEvent = class PointerEvent extends MouseEvent {} as unknown as typeof PointerEvent
}
