import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/* One figure with a small uppercase label above it and a caption below, on
 * Tenon's raised surface. Binder's retouch is built in: the figure in ink and
 * the label bold, tracked and uppercase. `tone` colours the figure. */

const valueTone = cva('font-stat text-stat tabular-nums', {
  variants: {
    tone: {
      default: '',
      accent: 'text-accent-text',
      success: 'text-success-text',
      warning: 'text-warning-text',
      error: 'text-error-text',
    },
  },
  defaultVariants: { tone: 'default' },
})

function Stat({
  eyebrow,
  value,
  caption,
  tone,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & VariantProps<typeof valueTone> & { eyebrow?: React.ReactNode; value: React.ReactNode; caption?: React.ReactNode }) {
  return (
    <div data-slot="stat" className={cn('flex flex-col gap-0.5 rounded-md border border-border bg-card px-4 py-3 text-foreground', className)} {...props}>
      {eyebrow && <span className="text-xs font-bold tracking-[.06em] text-muted-foreground uppercase">{eyebrow}</span>}
      <span className={valueTone({ tone })}>{value}</span>
      {caption && <span className="text-[length:var(--tenon-text-caption-size)] leading-[var(--tenon-text-caption-line-height)] text-muted-foreground">{caption}</span>}
    </div>
  )
}

export { Stat }
