import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/* What a list or panel says when it has nothing in it: a quiet line by
 * default, or a dashed box for a wide space, where one quiet line reads as a
 * failed load. The theme's Empty is the centred block for a whole page. */

const emptyNoteVariants = cva('text-sm text-muted-foreground', {
  variants: {
    variant: {
      line: 'px-1 pt-1.5 pb-2.5',
      boxed: 'rounded-2xl border border-dashed px-3 py-2.5',
    },
  },
  defaultVariants: { variant: 'line' },
})

function EmptyNote({ className, variant, ...props }: React.ComponentProps<'div'> & VariantProps<typeof emptyNoteVariants>) {
  return <div data-slot="empty-note" className={cn(emptyNoteVariants({ variant }), className)} {...props} />
}

export { EmptyNote }
