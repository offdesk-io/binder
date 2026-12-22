import { RiAddLine } from '@remixicon/react'
import { Button } from '@/components/ui/button'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { Rows } from '@/components/ui/rows'
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Contact, TimelineInteraction, TimelineItem } from '../../api/types'
import { useSession } from '../../app/session'
import { ColourTag } from '../../components/ColourTag'
import { Loading } from '../../components/Loading'
import { StepEntry } from '../../components/StepEntry'
import { stageColour } from '../../lib/colour'
import { LINK } from '../../lib/classes'
import { clock, day, safeHref, statusLine, typeWords } from '../../lib/format'
import { ownerName } from '../../lib/owners'
import type { Loaded } from '../../lib/useApi'
import { Section } from './Section'

interface Props {
  items: Loaded<TimelineItem[]>
  contacts: Contact[]
  onEdit: (i: TimelineInteraction) => void
  /** Show only the newest `limit` entries, then a link to the rest. */
  limit?: number
  /** Where "Show all" goes when a limit hides entries. */
  moreHref?: string
  /** An Add button in the section's heading row, for a past step. */
  onAdd?: () => void
}

export function TimelineSection({ items, contacts, onEdit, limit, moreHref, onAdd }: Props) {
  const { owners } = useSession().meta
  const names = new Map(contacts.map((c) => [c.id, c.name]))
  const { hash } = useLocation()

  // A search hit links to #i-<id>; bring that entry into view once it is drawn.
  useEffect(() => {
    if (hash && items.data) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'center' })
  }, [hash, items.data])

  return (
    <Section
      id="timeline"
      title="Timeline"
      action={onAdd && <Button size="sm" variant="secondary" onClick={onAdd} aria-label="Add past step"><RiAddLine data-icon="inline-start" />Add</Button>}
    >
      {items.error ? (
        <Alert variant="destructive"><AlertDescription>{items.error.message}</AlertDescription></Alert>
      ) : !items.data ? (
        <Loading />
      ) : items.data.length === 0 ? (
        <EmptyNote variant="boxed">Nothing logged yet.</EmptyNote>
      ) : (
        <>
          <Rows as="ol">
            {items.data.slice(0, limit ?? items.data.length).map((i) =>
              i.kind === 'status' ? (
                <li key={`s${i.id}`}>
                  <StepEntry
                    kind="past"
                    type={null}
                    tag={<ColourTag colour={stageColour(i.to_status)}>Stage</ColourTag>}
                    at={i.at}
                    meta={ownerName(owners, i.by_email)}
                    text={statusLine(i.from_status, i.to_status)}
                  />
                </li>
              ) : i.kind === 'bench' ? (
                <li key={`b${i.id}`}>
                  {/* at is the done day at midnight UTC: show that day, whatever the browser's zone */}
                  <StepEntry
                    kind="past"
                    type={null}
                    tag={<ToneBadge>Bench</ToneBadge>}
                    at={i.at.slice(0, 10)}
                    meta={i.by_email ? ownerName(owners, i.by_email) : undefined}
                    text={<>Finished in Bench: <a href={safeHref(i.url) ?? undefined} target="_blank" rel="noopener noreferrer" className={LINK}>{i.title}</a></>}
                  />
                </li>
              ) : (
                <li key={`i${i.id}`} id={`i-${i.id}`}>
                  <StepEntry
                    kind="past"
                    type={i.type}
                    channel={i.channel}
                    at={i.at}
                    time={clock(i.at)}
                    meta={ownerName(owners, i.by_email)}
                    text={i.summary}
                    next={i.next_step ? { text: i.next_step, due: i.next_step_due } : undefined}
                    people={i.contact_ids.map((id) => names.get(id)).filter((n): n is string => !!n)}
                    onEdit={() => onEdit(i)}
                    editLabel={`Edit ${typeWords(i.type, i.channel)} on ${day(i.at)}`}
                  />
                </li>
              ),
            )}
          </Rows>
          {limit !== undefined && moreHref && items.data.length > limit && (
            <Link to={moreHref} className="text-xs text-muted-foreground underline-offset-4 hover:underline">Show all {items.data.length}</Link>
          )}
        </>
      )}
    </Section>
  )
}
