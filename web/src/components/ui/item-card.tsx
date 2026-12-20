import * as React from 'react'
import { cn } from '@/lib/utils'

/* A record as a small card, as Tenon's Card drew it: an optional eyebrow, a
 * title, a summary, tags, a meta line and a footer, with a stripe down the left
 * edge in the `accent` colour. `interactive` makes the whole card a click
 * target. The stripe's colour travels as --tenon-card-accent, so a test or a
 * stylesheet can read it. Binder's title weight (650) and ink-coloured links
 * are built in. */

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
        'relative rounded-md border border-border bg-card py-2 pr-2.5 pl-3 text-foreground hover:border-faint-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        accent &&
          "before:pointer-events-none before:absolute before:inset-y-[-1px] before:left-[-1px] before:w-3 before:rounded-l-md before:bg-[var(--tenon-card-accent)] before:[clip-path:inset(0_var(--tenon-radius-md)_0_0)] before:content-['']",
        interactive && 'cursor-pointer transition-colors duration-[120ms] hover:border-border-accent',
        className,
      )}
      {...props}
    >
      {eyebrow && (
        <div
          data-slot="item-card-eyebrow"
          className="mb-1.5 flex items-center gap-1.5 font-sans text-overline-sm text-[color:var(--tenon-card-accent,var(--tenon-text-subtle))] [text-transform:var(--tenon-text-overline-sm-case)]"
        >
          {eyebrow}
        </div>
      )}
      {title && (
        <div className="flex min-w-0 items-baseline gap-2">
          <Title
            data-slot="item-card-title"
            className="m-0 min-w-0 text-[length:var(--tenon-text-body-sm-size)] leading-[var(--tenon-text-heading-4-line-height)] font-[650] [&_a]:text-foreground [&_a:hover]:text-foreground"
          >
            {title}
          </Title>
        </div>
      )}
      {part('mt-2.5 text-[length:var(--tenon-text-body-sm-size)] leading-relaxed text-muted-foreground', summary, 'item-card-summary')}
      {part('mt-1.5 flex flex-wrap items-center gap-1.5', tags, 'item-card-tags')}
      {part('mt-2 flex flex-wrap items-baseline gap-1 text-[length:var(--tenon-text-label-size)] text-faint-foreground', meta, 'item-card-meta')}
      {part('mt-1.5 text-[length:var(--tenon-text-label-size)] text-faint-foreground', footer, 'item-card-footer')}
      {children}
    </article>
  )
}

export { ItemCard }
export type { ItemCardProps }
