import { Button } from '@tiagopedras/tenon'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { typeColour } from '../lib/colour'
import { day, label } from '../lib/format'
import { ColourTag, DueDate } from './ColourTag'

/** How long Drop stays armed after the first click before it goes back to asking. */
export const DROP_ASK_MS = 5000

interface Props {
  /** A next step is planned and can be ticked; a past step is logged. */
  kind: 'next' | 'past'
  /** Null on a next step with no type of its own (the calendar's), which is tagged "Next step". */
  type: string | null
  /** A next step's due day (`YYYY-MM-DD`, or null), or the moment a past step happened (ISO). */
  at?: string | null
  /** A tag of its own, in place of the type's (a stage change, a Bench task). */
  tag?: ReactNode
  /** Leaves the date out, where the day is already the column the card sits in. */
  hideDate?: boolean
  /** `09:30`, or left out. */
  time?: string
  people?: string[]
  /** "Next" or "Planned" for a next step, who logged it for a past one. */
  meta?: string
  text?: ReactNode
  /** An old past step's own "Next: …" line. */
  next?: { text: string; due: string | null }
  /** The organisation, for a list that mixes several. */
  org?: { name: string; slug: string }
  /** Ticks a next step as done. Without it the checkbox is left out and its slot stays empty. */
  onDone?: () => void
  doneDisabled?: boolean
  doneLabel?: string
  onEdit?: () => void
  editLabel?: string
  /** Drops (deletes) a next step. The first click on Drop asks, the second one, within DROP_ASK_MS, calls this. Left
   * out, there is no Drop. */
  onDrop?: () => void
  dropLabel?: string
  /** Makes the whole card a click target, through the organisation's name, which becomes a button stretched over the
   * card (so a screen reader finds a button, and the tick inside the card is still a checkbox). Needs `org`. */
  onClick?: () => void
  /** Marks a next step that is past due. */
  overdue?: boolean
  /** One line for a calendar day: the tick, time, tag, organisation and the text cut short with an ellipsis. The full
   * text is the tooltip. Leaves out people, meta, Edit and the old Next line. */
  compact?: boolean
  /** An extra class on the card, such as the calendar's. */
  className?: string
  /** The organisation's slug, for the element a drawer hands focus back to when it closes. */
  openKey?: string
}

/** One step, planned or logged, as the Next steps list, the Timeline and the contact page show it: a column for the
 * tick (empty on a past step, so the two line up), then the type, date, time, people, meta and Edit on one line, and
 * the text under it. */
export function StepEntry({ kind, type, tag: ownTag, at = null, hideDate, time, people = [], meta, text, next, org, onDone, doneDisabled, doneLabel, onEdit, editLabel, onDrop, dropLabel, onClick, overdue, compact, className, openKey }: Props) {
  const [dropAsked, setDropAsked] = useState(false)
  useEffect(() => {
    if (!dropAsked) return
    const t = setTimeout(() => setDropAsked(false), DROP_ASK_MS)
    return () => clearTimeout(t)
  }, [dropAsked])
  const line = [people.length > 0 ? people.join(', ') : '', meta ?? ''].filter(Boolean).join(' · ')
  const tag = ownTag ?? (type ? <ColourTag colour={typeColour(type)}>{label(type)}</ColourTag> : null)
  const tick = kind === 'next' && onDone && (
    <input type="checkbox" className="tn-custom-event-check" checked={false} disabled={doneDisabled}
      aria-label={doneLabel ?? 'Mark done'} onChange={onDone} />
  )
  const orgName = org && (onClick
    ? <button type="button" className="tn-custom-event-org tn-custom-event-open" data-org-open={openKey} onClick={onClick}>{org.name}</button>
    : <Link to={`/o/${org.slug}`} className="tenon-caption">{org.name}</Link>)
  const flag = overdue && <span className="tn-custom-event-overdue">Overdue</span>

  if (compact) {
    return (
      <article className={['tn-custom-step', 'tn-custom-step--compact', className].filter(Boolean).join(' ')}
        title={typeof text === 'string' && text ? [org?.name, text].filter(Boolean).join(': ') : org?.name}>
        <div className="tn-custom-step-lead">{tick}</div>
        <div className="tn-custom-line">
          {time && <span className="tn-custom-line-time">{time}</span>}
          {flag}
          {tag}
          {orgName}
          {text && <span className="tn-custom-line-text">{text}</span>}
        </div>
      </article>
    )
  }

  return (
    <article className={['tn-custom-step', className].filter(Boolean).join(' ')}>
      <div className="tn-custom-step-lead">{tick}</div>
      <div className="tn-custom-entry">
        <div className="tn-cluster">
          {flag}
          {tag}
          {!hideDate && (kind === 'next' ? (at && <DueDate due={at} />) : <span className="tenon-caption">{day(at)}</span>)}
          {time && <span className="tenon-caption">{time}</span>}
          {orgName}
          <span className="tenon-caption tn-custom-entry-meta">{line}</span>
          {onEdit && (
            <Button size="sm" variant="ghost" aria-label={editLabel} onClick={(e) => { e.stopPropagation(); onEdit() }}>Edit</Button>
          )}
          {onDrop && (dropAsked ? (
            <Button size="sm" variant="destructive" aria-label={`Confirm drop: ${dropLabel ?? 'step'}`}
              onClick={(e) => { e.stopPropagation(); onDrop() }}>Drop this step</Button>
          ) : (
            <Button size="sm" variant="danger" aria-label={`Drop step: ${dropLabel ?? 'step'}`}
              onClick={(e) => { e.stopPropagation(); setDropAsked(true) }}>Drop</Button>
          ))}
        </div>
        {text && <p className="tenon-body tn-custom-body">{text}</p>}
        {next && (
          <p className="tenon-body tn-custom-muted">
            Next: {next.text}
            {next.due && <> · <DueDate due={next.due} /></>}
          </p>
        )}
      </div>
    </article>
  )
}
