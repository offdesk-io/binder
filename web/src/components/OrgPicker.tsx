import { ListView, Modal } from '@tiagopedras/tenon'
import { Input } from '@/components/ui/input'
import { useEffect, useState } from 'react'
import type { Org } from '../api/types'
import { label } from '../lib/format'

interface Props {
  open: boolean
  /** Undefined while the list is still loading. */
  orgs: Org[] | undefined
  onPick: (org: Org) => void
  onClose: () => void
}

/** Picks the organisation a new step belongs to: a search box over the list, A to Z. A dropped organisation is left
 * out, since the calendar does not show its steps. */
export function OrgPicker({ open, orgs, onPick, onClose }: Props) {
  const [find, setFind] = useState('')
  useEffect(() => {
    if (open) setFind('')
  }, [open])
  const needle = find.trim().toLowerCase()
  const shown = (orgs ?? [])
    .filter((o) => o.status !== 'dropped' && (!needle || o.name.toLowerCase().includes(needle)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  return (
    <Modal open={open} onClose={onClose} title="Add a next step" subtitle="Which organisation is it for?" size="sm">
      <div className="tn-stack">
        <Input type="search" aria-label="Find an organisation" placeholder="Find an organisation…" autoFocus
          value={find} onChange={(e) => setFind(e.target.value)} />
        <ListView
          className="tn-custom-orgpicker"
          aria-label="Organisations"
          items={shown}
          getKey={(o) => String(o.id)}
          getTitle={(o) => o.name}
          getMeta={(o) => label(o.kind)}
          onOpen={onPick}
          empty={orgs ? 'No organisation matches.' : 'Loading…'}
        />
      </div>
    </Modal>
  )
}
