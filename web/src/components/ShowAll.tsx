import { useState } from 'react'
import { useOffdesk } from '../lib/useOffdesk'

/**
 * A list that shows its first `cap` entries in the OFFDESK themes, with a line at its foot for the rest. The other
 * themes show it all. `limit` is how many to draw, `line` goes under the list, and `open` shows the rest.
 */
export function useShowAll(total: number, cap: number) {
  const offdesk = useOffdesk()
  const [all, setAll] = useState(false)
  const capped = offdesk && total > cap
  return {
    limit: capped && !all ? cap : total,
    open: () => setAll(true),
    line: capped ? (
      <button type="button" data-show-all="" data-mono="" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? 'Show less' : 'Show all'}
      </button>
    ) : null,
  }
}
