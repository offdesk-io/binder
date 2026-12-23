import { useEffect, useState } from 'react'

/* How the OFFDESK themes mark a column's status: a dot before its title, or a rule across its top. One value, written
 * to <html data-marker>, so only one of the two ever shows. Temporary, with the header's button. */
export type Marker = 'dot' | 'rule'

const KEY = 'binder-marker'
// Undecided: dot or rule has not been chosen as the default.
const DEFAULT: Marker = 'dot'

const isMarker = (v: string | null): v is Marker => v === 'dot' || v === 'rule'

function write(marker: Marker) {
  try {
    localStorage.setItem(KEY, marker)
  } catch {
    // Kept for this visit only.
  }
}

/** ?marker= in the address wins, then what was chosen before. */
function read(): Marker {
  const asked = new URLSearchParams(window.location.search).get('marker')
  if (isMarker(asked)) {
    write(asked)
    return asked
  }
  try {
    const kept = localStorage.getItem(KEY)
    if (isMarker(kept)) return kept
  } catch {
    // Storage can be off.
  }
  return DEFAULT
}

export function useMarker(): [Marker, (m: Marker) => void] {
  const [marker, setMarker] = useState(read)
  useEffect(() => { document.documentElement.dataset.marker = marker }, [marker])
  return [marker, (m) => { write(m); setMarker(m) }]
}
