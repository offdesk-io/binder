import { FormField } from '@/components/ui/form-field'
import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { api } from '../api/endpoints'
import type { SearchHit } from '../api/types'

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** The contacts at a company whose name has a word starting with each word typed. The search also matches notes,
 * emails and the like, which a name box should not offer, and a referrer's own person is a referrer already. */
export function namedContacts(hits: SearchHit[], typed: string): SearchHit[] {
  const words = plain(typed).split(/\s+/).filter(Boolean)
  return hits.filter((h) => {
    if (h.kind !== 'contact' || h.org_kind === 'referrer') return false
    const name = plain(h.title).split(/[\s-]+/)
    return words.every((w) => name.some((n) => n.startsWith(w)) || plain(h.title).startsWith(w))
  })
}

interface Props {
  value: string
  error?: string
  onChange: (name: string) => void
  /** An existing contact was chosen from the list. */
  onPick: (hit: SearchHit) => void
}

/**
 * A person's name, completed from the contacts at every company. The theme has no combobox, so this is a FormField with a
 * list under it: arrows move, Enter or a click picks, Escape closes the list and leaves the form open. The list opens
 * only on typing, and a failed search offers nothing.
 */
export function PersonName({ value, error, onChange, onPick }: Props) {
  const listId = useId()
  const [typed, setTyped] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [active, setActive] = useState(-1)
  const open = hits.length > 0

  useEffect(() => {
    const q = typed.trim()
    setActive(-1)
    if (q.length < 2) {
      setHits([])
      return
    }
    let live = true
    const t = setTimeout(() => {
      api.search(q).then(
        (found) => { if (live) setHits(namedContacts(found, q).slice(0, 6)) },
        () => { if (live) setHits([]) },
      )
    }, 200)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [typed])

  const close = () => {
    setTyped('')
    setHits([])
  }

  // The Dialog (Radix) closes on Escape from a capturing listener on the document, so this one sits a step before it, on the window.
  useEffect(() => {
    if (!open) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  const pick = (hit: SearchHit) => {
    close()
    onPick(hit)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (i < 0 ? (step > 0 ? 0 : hits.length - 1) : (i + step + hits.length) % hits.length))
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && active >= 0) {
      e.preventDefault()
      pick(hits[active])
    }
  }

  return (
    <div className="min-w-0">
      <FormField
        label="Name"
        required
        error={error}
        value={value}
        autoFocus
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          const next = (e.target as HTMLInputElement).value
          setTyped(next)
          onChange(next)
        }}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="Existing contacts" className="m-0 mt-1 flex list-none flex-col border bg-popover p-1 text-sm text-popover-foreground shadow-md [&>li]:cursor-pointer [&>li]:px-2 [&>li]:py-1.5 [&>li]:[overflow-wrap:anywhere] [&>li:hover]:bg-muted [&>li[aria-selected=true]]:bg-muted">
          {hits.map((h, i) => (
            <li key={h.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              // Keeps the focus in the box, so the blur does not close the list before the click lands.
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)}>
              <span>{h.title}</span> <span className="text-muted-foreground">{h.org_name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
