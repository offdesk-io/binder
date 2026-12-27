import { Board, ColumnAdd, type BoardMove } from '@/components/ui/board'
import type { Org } from '../../api/types'
import { OrgCard } from '../../components/OrgCard'
import { stripeColour } from '../../lib/colour'
import { label, moneyShort } from '../../lib/format'
import { FOLDED_BY_DEFAULT, landsAt, type Stage } from '../../lib/pipeline'

interface Props {
  stages: Stage[]
  /** What the cards are, plural and lower case: "leads", "partners". */
  noun: string
  /** The board's accessible name. */
  title: string
  /** The column headings' element: h2, unless the board sits under a heading of its own. */
  columnTitleAs?: 'h2' | 'h3'
  /** The stage whose cards open but are never dragged out (Won). Dropping on it still works. */
  locked?: string
  onOpen: (org: Org) => void
  /** A card was dropped on another stage's column. */
  onMove: (org: Org, status: string) => void
  /** What the add button says it adds. */
  adds?: string
  /** The add button at the foot of a column: a new organisation in that stage. Left out, no column has one. */
  onAdd?: (status: string) => void
  /** Which board's folded columns these are, so two boards that share a stage name fold apart. */
  foldScope?: string
}

/** The Pipeline as a Board: one column per stage, each holding its organisations as cards. On a phone the
 * columns sit side by side and the board scrolls sideways, snapping to a column. Dragging a card to another column
 * changes its status; keyboard users move a held card with the arrow keys or change it from the drawer. */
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
        empty: s.status === locked ? 'No clients won yet' : `No ${noun}`,
      }))}
      items={orgs}
      getKey={(i) => String(i.org.id)}
      getColumn={(i) => i.status}
      landsAt={(i, to) => landsAt(i.org, stages.find((s) => s.status === to)!)}
      canDrop={(_i, to, from) => from === to || from !== locked}
      onOpen={(i) => onOpen(i.org)}
      onMove={(m: BoardMove<(typeof orgs)[number]>) => {
        if (m.from === m.to || m.from === locked) return false
        onMove(m.item.org, m.to)
      }}
      foldable
      foldKey={`binder.board.fold.${foldScope}`}
      renderCard={(i) => <OrgCard org={i.org} onOpen={onOpen} showStatus={false} openOnCard stripe={false} />}
    />
  )
}
