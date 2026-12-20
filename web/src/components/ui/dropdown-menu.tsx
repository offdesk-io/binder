import * as React from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { cn } from '@/lib/utils'

/* shadcn/ui's Dropdown Menu, the parts Binder uses, with the look of Tenon's
 * Dropdown panel: a raised box with an overlay shadow, small group headings
 * in capitals, and items that tint on hover or focus. A checked radio item is
 * bolder rather than carrying a dot. The content sits above a Modal (z 80),
 * since it is portalled to the body. */

function DropdownMenu(props: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  return <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} />
}

function DropdownMenuTrigger(props: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

function DropdownMenuContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        className={cn(
          'z-90 box-border max-h-[240px] overflow-auto rounded-md border border-border bg-popover p-[5px] text-popover-foreground shadow-overlay',
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  )
}

function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-label"
      className={cn('px-[9px] pt-[7px] pb-[3px] text-[length:var(--tenon-text-label-size)] font-semibold tracking-[0.04em] text-muted-foreground uppercase', className)}
      {...props}
    />
  )
}

function DropdownMenuRadioGroup(props: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  return <DropdownMenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

function DropdownMenuRadioItem({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(
        'box-border flex w-full cursor-pointer items-center gap-2 rounded-default px-[9px] py-[7px] text-left font-label text-[length:var(--tenon-text-label-size)] font-semibold text-foreground [outline:none] select-none',
        'data-highlighted:bg-secondary data-[state=checked]:font-bold data-disabled:cursor-default data-disabled:text-faint-foreground',
        className,
      )}
      {...props}
    />
  )
}

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem }
