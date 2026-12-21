import type { ReactNode } from 'react'
import { ToneBadge, badgeVariant } from '@/components/ui/tone-badge'
import { dueTone, type Colour } from '../lib/colour'
import { day } from '../lib/format'

/**
 * A ToneBadge in a Binder colour. Tenon draws a chart colour as text on the neutral chip, and in light mode six of
 * the ten fail AA there. On the raised surface each reaches AA in both themes, so a chart colour sits on a raised
 * chip with a hairline edge. The label is always there beside the colour.
 */
export function ColourTag({ colour, children }: { colour: Colour; children: ReactNode }) {
  return (
    <ToneBadge
      variant={badgeVariant(colour.tone, colour.chart)}
      dot
      className={colour.chart ? 'bg-card ring-1 ring-border ring-inset' : undefined}
    >
      {children}
    </ToneBadge>
  )
}

/** A small dot in a colour, for a legend, a column head or a segment. It is decorative: the label next to it carries the meaning. */
export function ColourDot({ colour }: { colour: Colour }) {
  return <span data-slot="dot" className="inline-block size-2 flex-none rounded-full align-middle" aria-hidden="true" style={{ backgroundColor: colour.mark }} />
}

/** A due date in a ToneBadge: urgent when past due, soon when due within three days, neutral otherwise. */
export function DueDate({ due }: { due: string }) {
  return <ToneBadge variant={dueTone(due)}>{day(due)}</ToneBadge>
}
