import { useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Org } from '../api/types'
import { saveErrorText } from './forms'
import { cardsUnder, putBack, putBeside, undoMove, type Spot } from './pipeline'
import type { Loaded } from './useApi'

interface Move {
  /** The record before the move, and the cards that were under it. */
  was: Org
  under: number[]
  /** The stage and place sent, and the record as it is shown there. */
  status: string
  spot: Spot
  shown: Org
}

/** The moves of a board's cards: each shown at once, then saved. A failed one puts the card back where it was; a stale one
 * (409) takes the server's current copy. They are saved one at a time in the order they were made, since a card can be
 * put down beside one whose own move is still on its way. A card moved again before its save is back is saved again after
 * it, on top of the copy the server gave back. `place` puts a saved record in the page's list. */
export function useBoardMoves(orgs: Loaded<Org[]>, place: (prev: Org[] | undefined, org: Org) => Org[]) {
  const [error, setError] = useState<string>()
  const queue = useRef<Move[]>([])

  async function move(was: Org, status: string, spot: Spot, shown: Org = { ...was, status }) {
    const moves = queue.current
    setError(undefined)
    orgs.setData((prev) => putBeside(place(prev, shown), was.id, spot))
    moves.push({ was, under: cardsUnder(orgs.data ?? [], was), status, spot, shown })
    if (moves.length > 1) return // the call that is saving gets to it
    while (moves.length) {
      const now = moves[0]!
      const last = () => moves.filter((m) => m.was.id === now.was.id).pop()!
      try {
        const saved = await api.moveOrg(now.was.id, { updated_at: now.was.updated_at, status: now.status, ...now.spot })
        const { kind, status, won_at } = last().shown
        const again = last() !== now
        moves.shift()
        for (const m of moves) if (m.was.id === saved.id) m.was = { ...m.was, updated_at: saved.updated_at }
        orgs.setData((prev) => place(prev, again ? { ...saved, kind, status, won_at } : saved))
      } catch (e) {
        const { shown } = last()
        moves.splice(0, moves.length, ...moves.filter((m) => m.was.id !== now.was.id))
        setError(saveErrorText(e))
        const current = e instanceof ApiError && e.status === 409 ? (e.current as Org | undefined) : undefined
        orgs.setData((prev) => {
          if (!current) return undoMove(prev, now.was, shown, now.under)
          const list = place(prev, current)
          return current.status === now.was.status ? putBack(list, current.id, now.under) : list
        })
      }
    }
  }

  return { move, error, clearError: () => setError(undefined) }
}
