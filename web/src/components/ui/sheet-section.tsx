import * as React from 'react'
import { RiArrowRightSLine } from '@remixicon/react'
import { cn } from '@/lib/utils'

/* One section of a sheet: a rule above it when it follows another, a title
 * that folds the section away,
 * and a count and buttons beside the title. The fold is a native <details>,
 * so the browser holds it open or shut and nothing here keeps state.
 *
 * Three distances, set here and nowhere else: the title to the first line
 * 12px, item to item 8px (12px in a form), and 24px either side of the rule,
 * the gap of the column the sections stand in. */

interface SheetSectionProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title' | 'onToggle'> {
  title: React.ReactNode
  /** Beside the title, quieter. */
  count?: React.ReactNode
  /** Buttons at the right of the title row. A click on them does not fold the section. */
  action?: React.ReactNode
  /** Folds as a <details>. Default true; false is a heading that does not fold, its title lined up with the ones
   * that do. */
  collapsible?: boolean
  /** Read on each render. Open unless explicitly false; between renders the browser keeps whatever the reader opened
   * or shut. */
  open?: boolean
  /** Written to data-collapse, for whatever remembers the state. */
  collapseKey?: string
  /** Told when the reader opens or shuts it, and not when it is first drawn. */
  onToggle?: (open: boolean) => void
  /** 'list' spaces what is inside 8px apart, for rows and cards; 'form' 12px, for whole fields. */
  layout?: 'list' | 'form'
}

/* The state each section was last seen in, by element, so a toggle event that changes nothing is not passed on. Some
 * browsers fire one when a <details> is first drawn open; that is the section being drawn, not the reader opening
 * it. */
const seen = new WeakMap<Element, boolean>()

function toggled(drawnOpen: boolean, onToggle: (open: boolean) => void) {
  return (e: React.SyntheticEvent<HTMLElement>) => {
    const el = e.currentTarget as HTMLDetailsElement
    const was = seen.has(el) ? seen.get(el) : drawnOpen
    seen.set(el, el.open)
    if (el.open !== was) onToggle(el.open)
  }
}

/* A click in the title row's action must not also fold the section. A link or a form control there keeps its own
 * click, since cancelling it would cancel what it does. */
function keepFold(e: React.MouseEvent<HTMLElement>) {
  const at = e.target as Element | null
  if (at?.closest?.('[data-slot="sheet-section-action"]') && !at.closest('a[href], input, select, textarea, label')) {
    e.preventDefault()
  }
}

function SheetSection({
  title, count, action, collapsible = true, open, collapseKey, onToggle, layout = 'list', className, children, ...rest
}: SheetSectionProps) {
  const classes = cn(
    'group/section block min-w-0',
    // A rule between two sections. The first in a column has nothing above it to be told apart from.
    '[[data-slot=sheet-section]+&]:border-t [[data-slot=sheet-section]+&]:border-t-border [[data-slot=sheet-section]+&]:pt-6',
    className,
  )
  const head = (
    <>
      {/* A chevron, turned a quarter when open. A heading that does not fold keeps the room, so every title
          starts at the same place. */}
      <RiArrowRightSLine
        aria-hidden="true"
        className={cn(
          'size-4 flex-none text-muted-foreground transition-transform duration-120 ease-[ease] motion-reduce:transition-none',
          'group-open/section:rotate-90',
          !collapsible && 'invisible',
        )}
      />
      <h3
        data-slot="sheet-section-title"
        className="m-0 min-w-0 font-heading text-sm leading-normal font-semibold text-inherit"
      >
        {title}
      </h3>
      {count != null && count !== false ? (
        <span className="ml-1.5 flex-none text-xs text-muted-foreground tabular-nums">
          {count}
        </span>
      ) : null}
      {action ? (
        <span data-slot="sheet-section-action" className="ml-auto flex flex-none items-center gap-2 whitespace-nowrap">{action}</span>
      ) : null}
    </>
  )
  const headClass = 'flex min-w-0 items-center gap-1 text-foreground'
  const body = children != null && children !== false ? (
    <div className={cn('mt-3 flex min-w-0 flex-col', layout === 'form' ? 'gap-3' : 'gap-2')}>{children}</div>
  ) : null

  if (!collapsible) {
    return (
      <section data-slot="sheet-section" className={classes} data-collapse={collapseKey} {...rest}>
        <div data-slot="sheet-section-head" className={headClass}>{head}</div>
        {body}
      </section>
    )
  }
  return (
    <details
      data-slot="sheet-section"
      className={classes}
      data-collapse={collapseKey}
      open={open !== false}
      onToggle={onToggle ? toggled(open !== false, onToggle) : undefined}
      {...rest}
    >
      <summary
        data-slot="sheet-section-head"
        className={cn(
          headClass,
          "cursor-pointer list-none rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/30 [&::-webkit-details-marker]:hidden [&::marker]:content-['']",
        )}
        onClick={action ? keepFold : undefined}
      >
        {head}
      </summary>
      {body}
    </details>
  )
}

export { SheetSection }
