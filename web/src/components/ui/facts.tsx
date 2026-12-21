import * as React from 'react'
import { cn } from '@/lib/utils'

/* Key-value facts as a description list: the label muted on the left, the value
 * to its right, wrapping together. Put `dt` and `dd` straight inside. */

function Facts({ className, ...props }: React.ComponentProps<'dl'>) {
  return (
    <dl
      data-slot="facts"
      className={cn(
        'm-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm',
        '[&>dt]:text-muted-foreground [&>dd]:m-0 [&>dd]:flex [&>dd]:min-w-0 [&>dd]:flex-wrap [&>dd]:gap-1 [&>dd]:[overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    />
  )
}

export { Facts }
