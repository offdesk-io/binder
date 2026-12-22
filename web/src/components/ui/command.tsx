import * as React from 'react'
import { Command as CommandPrimitive } from 'cmdk'
import { cn } from '@/lib/utils'

/* shadcn/ui's Command (cmdk), the parts Binder uses: a search box over a
 * list you pick from with the arrows and Enter, or a click. The box is drawn
 * as the theme's Input, and the list as rows with a rule between them, a
 * title over a quieter line. The
 * row under the pointer or the arrows is the one Enter picks, and its row
 * is tinted. Give `shouldFilter={false}` to filter the items
 * yourself. The box is named by Command's `label`, which cmdk draws as a
 * hidden label, and the list by its own `label`. */

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return <CommandPrimitive data-slot="command" vimBindings={false} className={cn('flex min-w-0 flex-col gap-4 *:min-w-0', className)} {...props} />
}

function CommandInput({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return <CommandPrimitive.Input data-slot="command-input" className={cn('h-9 w-full min-w-0 rounded-2xl border border-transparent bg-input/50 px-3 py-1 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 md:text-sm', className)} {...props} />
}

function CommandList({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.List>) {
  return <CommandPrimitive.List data-slot="command-list" className={cn('min-w-0 text-foreground outline-none', className)} {...props} />
}

function CommandEmpty({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn('m-0 pb-3 text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}

function CommandItem({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        'group/item flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-xl px-2 py-2 [overflow-wrap:anywhere] data-[selected=true]:bg-muted',
        className,
      )}
      {...props}
    />
  )
}

/** A row's title. */
function CommandItemTitle({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="command-item-title"
      className={cn('text-sm font-medium text-foreground', className)}
      {...props}
    />
  )
}

/** The quieter line under a row's title. */
function CommandItemMeta({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="command-item-meta"
      className={cn('text-xs text-muted-foreground', className)}
      {...props}
    />
  )
}

export { Command, CommandInput, CommandList, CommandEmpty, CommandItem, CommandItemTitle, CommandItemMeta }
