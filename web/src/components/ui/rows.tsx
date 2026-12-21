import * as React from 'react'
import { cn } from '@/lib/utils'

/* A list of lines spaced the way the preview's panels space theirs: activity,
 * search hits, the timeline and the other lists of a panel. */

function Rows({ as: List = 'ul', className, ...props }: Omit<React.ComponentProps<'ul'>, 'ref'> & { as?: 'ul' | 'ol' }) {
  return (
    <List
      data-slot="rows"
      className={cn(
        'm-0 flex list-none flex-col gap-3 p-0',
        '[&>li]:min-w-0 [&>li]:[overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    />
  )
}

export { Rows }
