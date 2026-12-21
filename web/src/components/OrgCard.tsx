import { ToneBadge } from '@/components/ui/tone-badge'
import { ItemCard, type ItemCardProps } from '@/components/ui/item-card'
import type { MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../app/session'
import type { Org } from '../api/types'
import { stripeColour } from '../lib/colour'
import { ago, firstLine, moneyShort } from '../lib/format'
import { ownerInitials, ownerName } from '../lib/owners'
import { openInPlace } from '../lib/openInPlace'
import { DueDate } from './ColourTag'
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
  /** A click anywhere on the card opens it, as the name's link does. The click is handled once, on the card, and the
   * link stays a real link for the keyboard and a modified click. */
  openOnCard?: boolean
}

/**
 * One organisation as a card: sector as the eyebrow in muted text, the name, the summary's first line, and a
 * row of chips (value, the initials of whoever handles it). The left stripe takes its colour from the stage. A referrer
 * is a person, so its card has no eyebrow, counts who they introduced and says when we were last
 * in touch, with no value. Any other ItemCard prop passes through. The name link carries data-org-open, so the drawer can hand focus back to this card when it closes.
 */
export function OrgCard({ org, onOpen, showStatus = true, openOnCard = false, ...rest }: OrgCardProps) {
  const { owners } = useSession().meta
  const open = (e: MouseEvent<HTMLElement>) => {
    if (onOpen) openInPlace(e, () => onOpen(org))
  }
  const referrer = org.kind === 'referrer'
  const summary = firstLine(org.summary)
  const handler = org.owner_email && (
    <span className="tn-custom-avatar" title={`Handled by ${ownerName(owners, org.owner_email)}`}>{ownerInitials(owners, org.owner_email)}</span>
  )
  return (
    <ItemCard
      eyebrow={!referrer && org.sector?.trim() ? <SectorLabel sector={org.sector} /> : undefined}
      title={
        <Link to={`/o/${org.slug}`} data-org-open={org.slug} onClick={openOnCard ? undefined : open}>
          {org.name}
        </Link>
      }
      titleAs="h3"
      accent={stripeColour(org.status)}
      tags={showStatus ? <StatusTag status={org.status} /> : undefined}
      interactive={openOnCard || undefined}
      onClick={openOnCard ? open : undefined}
      summary={summary ? <span className={referrer ? 'tn-custom-muted tn-custom-clamp' : 'tn-custom-muted'}>{summary}</span> : undefined}
      footer={
        <span className="tn-custom-chiprow">
          {referrer ? (
            <>
              {org.introduced.length > 0 && <ToneBadge>{org.introduced.length} introduced</ToneBadge>}
              {org.last_contact && <ToneBadge>{ago(org.last_contact)}</ToneBadge>}
            </>
          ) : (
            org.value_estimate != null && <ToneBadge>{moneyShort(org.value_estimate)}</ToneBadge>
          )}
          {handler}
        </span>
      }
      {...rest}
    />
  )
}
