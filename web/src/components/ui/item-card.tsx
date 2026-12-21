import * as React from 'react'
import { cn } from '@/lib/utils'

/* A record as a small card, in the theme's Card look: an optional eyebrow, a
 * title, a summary, tags, a meta line and a footer, with a stripe down the left
 * edge in the `accent` colour. `interactive` makes the whole card a click
 * target. The stripe's colour travels as --tenon-card-accent, so a test or a
 * stylesheet can read it. */

interface ItemCardProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  eyebrow?: React.ReactNode
  title?: React.ReactNode
  /** The title's element: h2 for a card that heads a section, h3 inside a list. */
  titleAs?: React.ElementType
  /** The stripe's colour, as a CSS value. */
  accent?: string
  summary?: React.ReactNode
  tags?: React.ReactNode
  meta?: React.ReactNode
  footer?: React.ReactNode
  interactive?: boolean
}

const part = (cls: string, content: React.ReactNode, slot: string) =>
  content ? <div data-slot={slot} className={cls}>{content}</div> : null

function ItemCard({
  eyebrow,
  title,
  titleAs: Title = 'div',
  accent,
  summary,
  tags,
  meta,
  footer,
  interactive,
  className,
  style,
  children,
  ...props
}: ItemCardProps) {
  return (
    <article
      data-slot="item-card"
      style={accent ? ({ '--tenon-card-accent': accent, ...style } as React.CSSProperties) : style}
      className={cn(
        'relative overflow-hidden rounded-2xl bg-card py-2.5 pr-3 pl-3.5 text-sm text-card-foreground shadow-sm ring-1 ring-foreground/5 outline-none focus-visible:ring-3 focus-visible:ring-ring/30 dark:ring-foreground/10',
        accent &&
          "before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[var(--tenon-card-accent)] before:content-['']",
        interactive && 'cursor-pointer transition-shadow hover:ring-foreground/15',
        className,
      )}
      {...props}
    >
      {eyebrow && (
        <div
          data-slot="item-card-eyebrow"
          className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
        >
          {eyebrow}
        </div>
      )}
      {title && (
        <div className="flex min-w-0 items-baseline gap-2">
          <Title
            data-slot="item-card-title"
            className="m-0 min-w-0 font-heading text-sm leading-snug font-medium [&_a]:text-foreground [&_a:hover]:text-foreground"
          >
            {title}
          </Title>
        </div>
      )}
      {part('mt-2 text-sm leading-relaxed text-muted-foreground', summary, 'item-card-summary')}
      {part('mt-1.5 flex flex-wrap items-center gap-1.5', tags, 'item-card-tags')}
      {part('mt-2 flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground', meta, 'item-card-meta')}
      {part('mt-1.5 text-xs text-muted-foreground', footer, 'item-card-footer')}
      {children}
    </article>
  )
}

export { ItemCard }
export type { ItemCardProps }
