import { Button } from '@tiagopedras/tenon'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { typeColour } from '../lib/colour'
import { day, label } from '../lib/format'
import { ColourTag, DueDate } from './ColourTag'

interface Props {
  /** A next step is planned and can be ticked; a past step is logged. */
  kind: 'next' | 'past'
  type: string
  /** A next step's due day (`YYYY-MM-DD`, or null), or the moment a past step happened (ISO). */
  at: string | null
  /** `09:30`, or left out. */
  time?: string
  people: string[]
  /** "Next" or "Planned" for a next step, who logged it for a past one. */
  meta: string
  text: ReactNode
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
  /** Makes the whole card a click target. The checkbox, links and Edit keep their own clicks. */
  onClick?: () => void
}

/** One step, planned or logged, as the Next steps list, the Timeline and the contact page show it: a column for the
 * tick (empty on a past step, so the two line up), then the type, date, time, people, meta and Edit on one line, and
 * the text under it. */
export function StepEntry({ kind, type, at, time, people, meta, text, next, org, onDone, doneDisabled, doneLabel, onEdit, editLabel, onClick }: Props) {
  return (
    <article className={`tn-custom-step${onClick ? ' tn-custom-step--click' : ''}`} onClick={onClick}>
      <div className="tn-custom-step-lead">
        {kind === 'next' && onDone && (
          <input type="checkbox" className="tn-custom-event-check" checked={false} disabled={doneDisabled}
            aria-label={doneLabel ?? 'Mark done'} onClick={(e) => e.stopPropagation()} onChange={onDone} />
        )}
      </div>
      <div className="tn-custom-entry">
        <div className="tn-cluster">
          <ColourTag colour={typeColour(type)}>{label(type)}</ColourTag>
          {kind === 'next' ? (at && <DueDate due={at} />) : <span className="tenon-caption">{day(at)}</span>}
          {time && <span className="tenon-caption">{time}</span>}
          {org && <Link to={`/o/${org.slug}`} className="tenon-caption" onClick={(e) => e.stopPropagation()}>{org.name}</Link>}
          <span className="tenon-caption tn-custom-entry-meta">
            {people.length > 0 && `${people.join(', ')} · `}{meta}
          </span>
          {onEdit && (
            <Button size="sm" variant="ghost" aria-label={editLabel} onClick={(e) => { e.stopPropagation(); onEdit() }}>Edit</Button>
          )}
        </div>
        <p className="tenon-body tn-custom-body">{text}</p>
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
