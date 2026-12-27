import { Board, ColumnAdd, type BoardMove } from '@/components/ui/board'
import type { Org } from '../../api/types'
import { OrgCard } from '../../components/OrgCard'
import { stripeColour } from '../../lib/colour'
import { label, moneyShort } from '../../lib/format'
import { FOLDED_BY_DEFAULT, type Spot, type Stage } from '../../lib/pipeline'

interface Props {
  stages: Stage[]
  /** What the cards are, plural and lower case: "leads", "partners". */
  noun: string
  /** The board's accessible name. */
  title: string
  /** The column headings' element: h2, unless the board sits under a heading of its own. */
  columnTitleAs?: 'h2' | 'h3'
  /** The stage whose cards open but are never dragged out (Won). Dropping on it still works, and puts the card first. */
  locked?: string
  onOpen: (org: Org) => void
  /** A card was put down in a stage, another or its own, between two of the cards shown there. */
  onMove: (org: Org, status: string, spot: Spot) => void
  /** What the add button says it adds. */
  adds?: string
  /** The add button at the foot of a column: a new organisation in that stage. Left out, no column has one. */
  onAdd?: (status: string) => void
  /** Which board's folded columns these are, so two boards that share a stage name fold apart. */
  foldScope?: string
}

/** The Pipeline as a Board: one column per stage, each holding its organisations as cards. On a phone the
 * columns sit side by side and the board scrolls sideways, snapping to a column. A card stays where it is
 * put: in another column, which changes its status, or higher or lower in its own. Keyboard users move a held card with the
 * arrow keys or change its status from the drawer. */
export function PipelineColumns({ stages, noun, title, columnTitleAs = 'h2', locked, adds = 'organisation', foldScope = noun, onOpen, onMove, onAdd }: Props) {
  const orgs = stages.flatMap((s) => s.orgs.map((o) => ({ org: o, status: s.status })))
  return (
    <Board
      aria-label={title}
      columnTitleAs={columnTitleAs}
      columns={stages.map((s) => ({
        key: s.status,
        label: label(s.status),
        count: s.orgs.length,
        extra: s.total > 0 ? moneyShort(s.total) : undefined,
        colour: stripeColour(s.status),
        muted: FOLDED_BY_DEFAULT.has(s.status),
        footer: onAdd && s.status !== locked
          ? <ColumnAdd aria-label={`Add ${adds} to ${label(s.status)}`} onClick={() => onAdd(s.status)}>Add {adds}</ColumnAdd>
          : undefined,
        sorted: s.status === locked,
        empty: s.status === locked ? 'No clients won yet' : `No ${noun}`,
      }))}
      items={orgs}
      getKey={(i) => String(i.org.id)}
      getColumn={(i) => i.status}
      order="hand"
      landsAt={() => 0}
      canDrop={(_i, to, from) => from === to || from !== locked}
      onOpen={(i) => onOpen(i.org)}
      onMove={(m: BoardMove<(typeof orgs)[number]>) => {
        if (m.from === locked) return false
        const id = (key: string | null) => (key === null ? null : Number(key))
        onMove(m.item.org, m.to, m.to === locked ? { before: null, after: null } : { before: id(m.before), after: id(m.after) })
      }}
      foldable
      foldKey={`binder.board.fold.${foldScope}`}
      renderCard={(i) => <OrgCard org={i.org} onOpen={onOpen} showStatus={false} openOnCard stripe={false} />}
    />
  )
}
