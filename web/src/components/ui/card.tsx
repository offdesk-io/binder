import * as React from 'react'
import { cn } from '@/lib/utils'

/* shadcn/ui's Card, drawn as Tenon's Column was: a raised panel with an
 * uppercase head over a body that spaces its children. The head carries
 * Binder's own retouch of Tenon's (bold, tracked, 41px tall). */

function Card({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section
      data-slot="card"
      className={cn(
        'flex min-h-30 flex-col rounded-lg border border-border bg-card text-card-foreground shadow-overlay',
        className,
      )}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        'm-0 flex min-h-[41px] items-center justify-between gap-2 border-b border-subtle px-3.25 pt-2.75 pb-2.25',
        'text-sm font-bold tracking-[.03em] text-muted-foreground uppercase',
        className,
      )}
      {...props}
    />
  )
}

type CardTitleProps = React.HTMLAttributes<HTMLElement> & {
  /** The title's element: h2 for a section of the page, h3 for one inside a view. */
  as?: React.ElementType
}

function CardTitle({ as: Title = 'h2', className, ...props }: CardTitleProps) {
  return <Title data-slot="card-title" className={cn('m-0 min-w-0 [font:inherit] tracking-[inherit]', className)} {...props} />
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-action" className={cn('flex min-w-0 flex-wrap items-center justify-end gap-2', className)} {...props} />
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('flex min-w-0 flex-1 flex-col gap-2 p-2', className)} {...props} />
}

/** A figure beside the title, quieter than it and never uppercase: how many things the panel holds. */
function CardCount({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="card-count"
      className={cn(
        'text-[length:var(--tenon-text-label-size)] font-semibold tracking-[var(--tenon-text-body-letter-spacing)] text-faint-foreground normal-case tabular-nums',
        className,
      )}
      {...props}
    />
  )
}

export { Card, CardHeader, CardTitle, CardAction, CardContent, CardCount }
