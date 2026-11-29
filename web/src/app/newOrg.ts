import { useEffect, type MutableRefObject } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { Kind, Org } from '../api/types'

/** What a page can fill in before the New form opens: the kind, and the stage the record starts in. */
export interface NewOrgPreset {
  kind?: Kind
  status?: string
}

/** What Layout hands its pages: the shared New form, and the slot where a page registers what to do with the result. */
export interface NewOrgContext {
  open: (preset?: NewOrgPreset) => void
  created: MutableRefObject<((org: Org) => void) | null>
}

/**
 * A page that lists organisations owns what happens to a new one (put its row in, clear what would hide it, open it).
 * Registers `onCreated` with Layout's New form while the page is mounted, and returns the function that opens the form,
 * so the page's own "add" button and the header's New share one form. The opener takes a preset for a button that
 * knows the kind or stage, such as a Pipeline column's. Outside Layout the opener does nothing.
 */
export function useNewOrg(onCreated: (org: Org) => void): (preset?: NewOrgPreset) => void {
  const ctx = useOutletContext<NewOrgContext | null | undefined>()
  const slot = ctx?.created
  // Each render swaps in the latest handler, so it never sees stale state.
  useEffect(() => {
    if (!slot) return
    slot.current = onCreated
    return () => {
      slot.current = null
    }
  })
  return ctx?.open ?? (() => {})
}
