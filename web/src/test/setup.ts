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

// jsdom has no ResizeObserver, which Radix's Slider measures its thumb with.
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

// jsdom has no scrollIntoView, which cmdk calls to keep the chosen row in view.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
