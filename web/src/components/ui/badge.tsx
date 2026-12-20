import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/* shadcn/ui's Badge with Tenon's Tag look: a pill in a status tone, or in one
 * of the ten chart colours as text on the neutral chip. `urgent` and `soon`
 * are Tenon's due-date tones. */

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'error' | 'info' | 'running' | 'urgent' | 'soon'
export type BadgeChart = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2 py-px font-sans text-tag whitespace-nowrap [text-transform:var(--tenon-text-transform-tag)]',
  {
    variants: {
      variant: {
        neutral: 'bg-secondary text-muted-foreground',
        accent: 'bg-selected text-accent-text',
        success: 'bg-success-subtle text-success-text',
        warning: 'bg-warning-subtle text-warning-text',
        error: 'bg-error-subtle text-error-text',
        info: 'bg-info-subtle text-info-text',
        running: 'bg-running-subtle text-running-text',
        urgent: 'bg-secondary text-status-over',
        soon: 'bg-secondary text-status-soon',
        'chart-1': 'bg-secondary text-chart-1',
        'chart-2': 'bg-secondary text-chart-2',
        'chart-3': 'bg-secondary text-chart-3',
        'chart-4': 'bg-secondary text-chart-4',
        'chart-5': 'bg-secondary text-chart-5',
        'chart-6': 'bg-secondary text-chart-6',
        'chart-7': 'bg-secondary text-chart-7',
        'chart-8': 'bg-secondary text-chart-8',
        'chart-9': 'bg-secondary text-chart-9',
        'chart-10': 'bg-secondary text-chart-10',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
)

/** The variant for a tone or a chart colour. A chart colour wins, as it does in Tenon's Tag. */
function badgeVariant(tone?: BadgeTone, chart?: BadgeChart): NonNullable<VariantProps<typeof badgeVariants>['variant']> {
  return chart ? (`chart-${chart}` as const) : (tone ?? 'neutral')
}

function Badge({
  className,
  variant,
  dot,
  children,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { dot?: boolean }) {
  return (
    <span data-slot="badge" data-variant={variant ?? 'neutral'} className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && <span aria-hidden="true" className="size-1.5 flex-none rounded-full bg-current" />}
      {children}
    </span>
  )
}

export { Badge, badgeVariant }
