import { Dialog, DialogBody, DialogContent, DialogHeader } from '@/components/ui/dialog'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandItemMeta, CommandItemTitle, CommandList } from '@/components/ui/command'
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

/** Picks the organisation a new step belongs to: a search box over the list, A to Z, picked with a click or the arrows
 * and Enter. A dropped organisation is left out, since the calendar does not show its steps. */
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
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent size="sm">
        <DialogHeader title="Add a next step" subtitle="Which organisation is it for?" />
        <DialogBody>
          <Command label="Find an organisation" shouldFilter={false}>
            <CommandInput placeholder="Find an organisation…" autoFocus
              value={find} onValueChange={setFind} />
            <CommandList label="Organisations">
              <CommandEmpty>{orgs ? 'No organisation matches.' : 'Loading…'}</CommandEmpty>
              {shown.map((o) => (
                <CommandItem key={o.id} value={String(o.id)} onSelect={() => onPick(o)}>
                  <div className="flex min-w-0 flex-col items-start gap-0.5">
                    <CommandItemTitle>{o.name}</CommandItemTitle>
                    <CommandItemMeta>{label(o.kind)}</CommandItemMeta>
                  </div>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
