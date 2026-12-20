import * as React from 'react'
import { Command as CommandPrimitive } from 'cmdk'
import { cn } from '@/lib/utils'
import { inputVariants } from '@/components/ui/input'

/* shadcn/ui's Command (cmdk), the parts Binder uses: a search box over a
 * list you pick from with the arrows and Enter, or a click. The box is
 * Input's, and the list has the look of Tenon's ListView: rows with a
 * subtle rule between them, a link-coloured title over a quieter line. The
 * row under the pointer or the arrows is the one Enter picks, and its title
 * takes the link's hover. Give `shouldFilter={false}` to filter the items
 * yourself. The box is named by Command's `label`, which cmdk draws as a
 * hidden label, and the list by its own `label`. */

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return <CommandPrimitive data-slot="command" vimBindings={false} className={cn('flex min-w-0 flex-col gap-4 *:min-w-0', className)} {...props} />
}

function CommandInput({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return <CommandPrimitive.Input data-slot="command-input" className={cn(inputVariants({ size: 'md' }), className)} {...props} />
}

function CommandList({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.List>) {
  return <CommandPrimitive.List data-slot="command-list" className={cn('min-w-0 text-foreground outline-none', className)} {...props} />
}

function CommandEmpty({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn('m-0 pb-3 text-[length:var(--tenon-text-label-size)] text-faint-foreground', className)}
      {...props}
    />
  )
}

function CommandItem({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        'group/item min-w-0 cursor-pointer border-t border-t-subtle py-3 [overflow-wrap:anywhere] first:border-t-0 first:pt-0 last:pb-0',
        className,
      )}
      {...props}
    />
  )
}

/** A row's title, in the link's colour. */
function CommandItemTitle({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="command-item-title"
      className={cn('font-[number:var(--tenon-text-label-weight)] text-link group-data-[selected=true]/item:text-link-hover group-data-[selected=true]/item:underline', className)}
      {...props}
    />
  )
}

/** The quieter line under a row's title. */
function CommandItemMeta({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="command-item-meta"
      className={cn('text-[length:var(--tenon-text-body-sm-size)] leading-[var(--tenon-text-body-sm-line-height)] text-muted-foreground', className)}
      {...props}
    />
  )
}

export { Command, CommandInput, CommandList, CommandEmpty, CommandItem, CommandItemTitle, CommandItemMeta }
