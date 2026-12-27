import { Checkbox } from '@tiagopedras/tenon/react'
import { cn } from '@/lib/utils'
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

/** One thing on the calendar, bare as in Google Calendar's month view: a dot in the type's colour, the time, lighter
 * than the title, then the title, one line cut short with an ellipsis. No background and no tags. The title is the
 * button that opens the record, stretched over the whole row; the tick of a next step sits above it. */
export function CalendarRow({ type, time, title, text, overdue, past, onDone, doneLabel, openKey, onOpen }: Props) {
  return (
    <article
      data-slot="calendar-row"
      data-past={past ? '' : undefined}
      data-overdue={overdue ? '' : undefined}
      className={cn(
        'group/row relative flex w-full min-w-0 cursor-pointer items-center gap-1.5 py-0.5 text-[13px] leading-5 font-normal whitespace-nowrap text-foreground md:py-0',
        '[&>*:not([data-slot=calendar-row-open])]:flex-none',
        // A shade darker on the grey of a day outside the month, to stay at 4.5:1 there.
        past && 'text-muted-foreground [td[data-outside]_&]:text-[color-mix(in_oklab,var(--muted-foreground)_90%,var(--foreground))]',
        overdue && 'text-error-text',
      )}
      title={text ? `${title}: ${text}` : title}
    >
      {onDone && (
        <Checkbox className="relative z-1 size-3.5 cursor-pointer" checked={false} aria-label={doneLabel ?? 'Mark done'} onCheckedChange={() => onDone()} />
      )}
      <ColourDot colour={typeColour(type ?? '')} />
      {time && (
        <span
          data-slot="calendar-row-time"
          className={cn(
            'font-normal tabular-nums',
            // A past or overdue row is one colour throughout.
            !past && !overdue && 'text-muted-foreground [td[data-outside]_&]:text-[color-mix(in_oklab,var(--muted-foreground)_90%,var(--foreground))]',
          )}
        >
          {time}
        </span>
      )}
      <button
        type="button"
        data-slot="calendar-row-open"
        data-org-open={openKey}
        onClick={onOpen}
        className={cn(
          'min-w-0 flex-[1_1_auto] cursor-pointer overflow-hidden [border:0] bg-transparent p-0 text-left font-[family-name:inherit] text-[length:inherit] leading-[inherit] font-medium text-inherit text-ellipsis group-hover/row:underline',
          // Stretched over the whole row, which is where its focus ring is drawn.
          "after:absolute after:inset-0 after:rounded-sm after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring focus-visible:after:outline-solid",
        )}
      >
        {title}
      </button>
      {overdue && <span className="sr-only">Overdue</span>}
    </article>
  )
}
