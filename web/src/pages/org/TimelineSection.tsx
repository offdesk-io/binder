import { RiAddLine } from '@remixicon/react'
import { Button } from '@tiagopedras/tenon/react'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { Rows } from '@/components/ui/rows'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Contact, TimelineInteraction, TimelineItem } from '../../api/types'
import { useSession } from '../../app/session'
import { ColourTag } from '../../components/ColourTag'
import { Loading } from '../../components/Loading'
import { useShowAll } from '../../components/ShowAll'
import { StepEntry } from '../../components/StepEntry'
import { stageColour } from '../../lib/colour'
import { LINK } from '../../lib/classes'
import { clock, day, safeHref, statusLine, typeWords } from '../../lib/format'
import { ownerName } from '../../lib/owners'
import type { Loaded } from '../../lib/useApi'
import { Section } from './Section'

/** The entries the whole timeline shows before "Show all" in the OFFDESK themes. */
const SHORT = 8

const keyOf = (i: TimelineItem) => `${i.kind}${i.id}`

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

  // A timeline with its own `limit` links elsewhere for the rest, so only the whole one is cut short here.
  const short = useShowAll(items.data?.length ?? 0, limit === undefined ? SHORT : Infinity)
  const [revealed, setRevealed] = useState(0)
  const loaded = items.data !== undefined

  // A link to an entry that is cut off opens the whole list.
  useEffect(() => {
    const at = items.data?.findIndex((i) => i.kind === 'interaction' && `#i-${i.id}` === hash) ?? -1
    if (at < SHORT) return
    short.open()
    setRevealed((n) => n + 1)
  }, [hash, loaded])

  // So does adding or editing one that would be cut off, so it stays on screen.
  const seen = useRef<Map<string, string>>(undefined)
  useEffect(() => {
    if (!items.data) return
    const before = seen.current
    seen.current = new Map(items.data.map((i) => [keyOf(i), JSON.stringify(i)]))
    if (before && items.data.slice(SHORT).some((i) => before.get(keyOf(i)) !== JSON.stringify(i))) short.open()
  }, [items.data])

  // A search hit links to #i-<id>; bring that entry into view once it is drawn.
  useEffect(() => {
    if (hash && items.data) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'center' })
  }, [hash, items.data, revealed])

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
            {items.data.slice(0, limit ?? short.limit).map((i) =>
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
          {short.line}
          {limit !== undefined && moreHref && items.data.length > limit && (
            <Link to={moreHref} className="text-xs text-muted-foreground underline-offset-4 hover:underline">Show all {items.data.length}</Link>
          )}
        </>
      )}
    </Section>
  )
}
