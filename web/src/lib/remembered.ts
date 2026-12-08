/** A choice kept per device. Storage can be off (a private window), so a read falls back and a write is dropped. */
export function readChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const kept = localStorage.getItem(key)
    return allowed.find((a) => a === kept) ?? fallback
  } catch {
    return fallback
  }
}

export function writeChoice(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The choice still applies, it just isn't remembered.
  }
}

/** Where the last page seen is kept: its path and query, such as /leads/board?owner=none. */
export const LAST_PAGE_KEY = 'binder.lastPage'
/** Set in this tab's session once Binder has opened, so only the first open of a session goes back to the last page. */
const OPENED_KEY = 'binder.opened'

export function rememberPage(path: string) {
  writeChoice(LAST_PAGE_KEY, path)
}

/** The page to go back to on a fresh open of the Overview: the last one seen, once per session, if it is not the
 * Overview itself. */
export function pageToRestore(): string | undefined {
  try {
    if (sessionStorage.getItem(OPENED_KEY)) return undefined
    const last = localStorage.getItem(LAST_PAGE_KEY)
    return last && last.startsWith('/') && last !== '/' ? last : undefined
  } catch {
    return undefined
  }
}

export function markOpened() {
  try {
    sessionStorage.setItem(OPENED_KEY, '1')
  } catch {
    // Without session storage every open of the Overview is a fresh one.
  }
}
