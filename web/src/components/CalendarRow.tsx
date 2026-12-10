import { typeColour } from '../lib/colour'
import { ColourDot } from './ColourTag'

interface Props {
  /** The step or interaction's type, which picks the dot's colour. */
  type: string | null
  /** `09:30`, or left out. */
  time?: string
  /** What the calendar calls it, "<Verb> <person>". */
  title: string
  /** The words behind it, for the tooltip. */
  text?: string | null
  /** True for a next step that is past due. */
  overdue?: boolean
  /** Fades a logged item from before today. Its dot stays. */
  past?: boolean
  /** Ticks a next step as done. Without it the checkbox is left out. */
  onDone?: () => void
  doneLabel?: string
  /** The organisation's slug, for the element a drawer hands focus back to when it closes. */
  openKey: string
  onOpen: () => void
}

/** One thing on the calendar, bare as in Google Calendar's month view: a dot in the type's colour, the time in the
 * title's own font, then the title, one line cut short with an ellipsis. No background and no tags. The title is the
 * button that opens the record, stretched over the whole row; the tick of a next step sits above it. */
export function CalendarRow({ type, time, title, text, overdue, past, onDone, doneLabel, openKey, onOpen }: Props) {
  const classes = ['tn-custom-calrow', past && 'tn-custom-calrow--past', overdue && 'tn-custom-calrow--overdue']
  return (
    <article className={classes.filter(Boolean).join(' ')} title={text ? `${title}: ${text}` : title}>
      {onDone && (
        <input type="checkbox" className="tn-custom-calrow-check" checked={false} aria-label={doneLabel ?? 'Mark done'} onChange={onDone} />
      )}
      <ColourDot colour={typeColour(type ?? '')} />
      {time && <span className="tn-custom-calrow-time">{time}</span>}
      <button type="button" className="tn-custom-calrow-open" data-org-open={openKey} onClick={onOpen}>{title}</button>
      {overdue && <span className="tn-custom-sr-only">Overdue</span>}
    </article>
  )
}
