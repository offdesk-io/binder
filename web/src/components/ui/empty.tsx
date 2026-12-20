import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/* What a list or panel says when it has nothing in it. Tenon's ColumnEmpty
 * rather than shadcn/ui's centred Empty: a faint line by default, or a
 * dashed box for a wide space, where one faint line reads as a failed load. */

const emptyVariants = cva('text-sm text-faint-foreground', {
  variants: {
    variant: {
      line: 'px-1 pt-1.5 pb-2.5',
      boxed: 'rounded-md border border-dashed border-border bg-background px-3 py-2.5',
    },
  },
  defaultVariants: { variant: 'line' },
})

function Empty({ className, variant, ...props }: React.ComponentProps<'div'> & VariantProps<typeof emptyVariants>) {
  return <div data-slot="empty" className={cn(emptyVariants({ variant }), className)} {...props} />
}

export { Empty }
