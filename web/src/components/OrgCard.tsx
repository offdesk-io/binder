import { Card, Tag, type CardProps } from '@tiagopedras/tenon'
import type { MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../app/session'
import type { Org } from '../api/types'
import { stageColour } from '../lib/colour'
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

interface OrgCardProps extends Omit<CardProps, 'title'> {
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
 * One organisation as a card: sector as the eyebrow in its colour, the name, the summary's first line, and a
 * row of chips (value, the initials of whoever handles it). The left stripe is the stage's colour. A referrer is a
 * person, so its card says where they work instead of a sector, counts who they introduced and says when we were last
 * in touch, with a grey stripe and no value. Any other Card prop passes through. The name link carries data-org-open, so the drawer can hand focus back to this card when it closes.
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
    <Card
      eyebrow={referrer
        ? org.works_at?.trim() ? `Works at ${org.works_at.trim()}` : undefined
        : org.sector?.trim() ? <SectorLabel sector={org.sector} /> : undefined}
      title={
        <Link to={`/o/${org.slug}`} data-org-open={org.slug} onClick={openOnCard ? undefined : open}>
          {org.name}
        </Link>
      }
      titleAs="h3"
      accent={referrer ? 'var(--tenon-text-faint)' : stageColour(org.status).mark}
      tags={showStatus ? <StatusTag status={org.status} /> : undefined}
      interactive={openOnCard || undefined}
      onClick={openOnCard ? open : undefined}
      summary={summary ? <span className={referrer ? 'tn-custom-muted tn-custom-clamp' : 'tn-custom-muted'}>{summary}</span> : undefined}
      footer={
        <span className="tn-custom-chiprow">
          {referrer ? (
            <>
              {org.introduced.length > 0 && <Tag>{org.introduced.length} introduced</Tag>}
              {org.last_contact && <Tag>{ago(org.last_contact)}</Tag>}
            </>
          ) : (
            org.value_estimate != null && <Tag>{moneyShort(org.value_estimate)}</Tag>
          )}
          {handler}
        </span>
      }
      {...rest}
    />
  )
}
