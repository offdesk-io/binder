import { ItemCard, type ItemCardProps } from '@/components/ui/item-card'
import type { MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Org } from '../api/types'
import { stripeColour } from '../lib/colour'
import { ago, firstLine, moneyShort } from '../lib/format'
import { openInPlace } from '../lib/openInPlace'
import { DueDate } from './ColourTag'
import { OwnerAvatar } from './OwnerAvatar'
import { SectorLabel } from './SectorLabel'
import { StatusTag } from './StatusTag'

export function NextStep({ org }: { org: Pick<Org, 'next_step' | 'next_step_due'> }) {
  if (!org.next_step) return null
  return (
    <span>
      {org.next_step}
      {org.next_step_due && <> · <DueDate due={org.next_step_due} /></>}
    </span>
  )
}

interface OrgCardProps extends Omit<ItemCardProps, 'title'> {
  org: Org
  /** Open the organisation in place (the drawer). A plain or keyboard click calls this; a modified click follows the link. */
  onOpen?: (org: Org) => void
  /** Show the stage tag. A card inside a stage's column leaves it off, since the column says it. */
  showStatus?: boolean
  /** A click anywhere on the card opens it, as the name's link does. It opens once, from the card; the link only stops
   * a plain click from also following it, and stays a real link for a modified click. */
  openOnCard?: boolean
  /** The stage's stripe down the left edge. A board leaves it off, since its column carries the stage's line. */
  stripe?: boolean
}

/**
 * One organisation as a card: sector as the eyebrow in muted text, the name, the summary's first line, and a
 * footer row (the value, and the initials of whoever handles it at the far end). The left stripe takes its colour from
 * the stage. A referrer
 * is a person, so its card has no eyebrow, counts who they introduced and says when we were last
 * in touch, with no value. Any other ItemCard prop passes through. The name link carries data-org-open, so the drawer can hand focus back to this card when it closes.
 */
export function OrgCard({ org, onOpen, showStatus = true, openOnCard = false, stripe = true, ...rest }: OrgCardProps) {
  const open = (e: MouseEvent<HTMLElement>) => {
    if (onOpen) openInPlace(e, () => onOpen(org))
  }
  const referrer = org.kind === 'referrer'
  const summary = firstLine(org.summary)
  return (
    <ItemCard
      eyebrow={!referrer && org.sector?.trim() ? <SectorLabel sector={org.sector} /> : undefined}
      title={
        <Link to={`/o/${org.slug}`} data-org-open={org.slug} onClick={openOnCard ? (e) => openInPlace(e, () => {}) : open}>
          {org.name}
        </Link>
      }
      titleAs="h3"
      accent={stripe ? stripeColour(org.status) : undefined}
      tags={showStatus ? <StatusTag status={org.status} /> : undefined}
      interactive={openOnCard || undefined}
      onClick={openOnCard ? open : undefined}
      summary={summary ? <span className={referrer ? 'line-clamp-2 [overflow-wrap:anywhere]' : 'line-clamp-1'}>{summary}</span> : undefined}
      footer={
        <span className="flex items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-x-2 font-medium tabular-nums">
            {referrer ? (
              <>
                {org.introduced.length > 0 && <span>{org.introduced.length} introduced</span>}
                {org.last_contact && <span className="font-normal text-muted-foreground">{ago(org.last_contact)}</span>}
              </>
            ) : (
              org.value_estimate != null && <span>{moneyShort(org.value_estimate)}</span>
            )}
          </span>
          <OwnerAvatar email={org.owner_email} chip />
        </span>
      }
      {...rest}
    />
  )
}
