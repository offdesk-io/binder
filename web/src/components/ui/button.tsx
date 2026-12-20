import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/* shadcn/ui's Button with Tenon's look and variants. `asChild` hands the
 * look to the child, as in shadcn: a router Link or a plain anchor becomes a
 * link-shaped button. `pressed` is Tenon's toggled-on state and sets
 * aria-pressed, so give it to a button that toggles and leave it undefined
 * on one that does not. Hover and press apply when the control is not
 * disabled, which holds for an anchor too. */

const buttonVariants = cva(
  [
    'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-default border border-transparent py-0 font-label text-label leading-none whitespace-nowrap no-underline hover:no-underline',
    'transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
    'disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled disabled:text-disabled-foreground',
    'aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-disabled aria-disabled:text-disabled-foreground',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground not-disabled:hover:bg-primary-hover not-disabled:active:bg-primary-active',
        secondary: 'border-border bg-card text-foreground not-disabled:hover:border-border-hover not-disabled:hover:bg-accent not-disabled:active:bg-active',
        outline: 'border-border bg-transparent text-muted-foreground not-disabled:hover:border-faint-foreground not-disabled:hover:text-foreground',
        dashed: 'border-dashed border-border bg-transparent text-muted-foreground not-disabled:hover:border-faint-foreground not-disabled:hover:text-foreground',
        ghost: 'bg-transparent text-muted-foreground not-disabled:hover:bg-accent not-disabled:hover:text-foreground not-disabled:active:bg-active',
        danger: 'border-error-border bg-error-subtle text-error-text not-disabled:hover:bg-error not-disabled:hover:text-error-foreground',
        confirm:
          'bg-success text-success-foreground not-disabled:hover:bg-[color-mix(in_srgb,var(--tenon-background-success)_88%,var(--tenon-text-default))] not-disabled:active:bg-[color-mix(in_srgb,var(--tenon-background-success)_78%,var(--tenon-text-default))]',
        destructive:
          'bg-error text-error-foreground not-disabled:hover:bg-[color-mix(in_srgb,var(--tenon-background-error)_88%,var(--tenon-text-default))] not-disabled:active:bg-[color-mix(in_srgb,var(--tenon-background-error)_78%,var(--tenon-text-default))]',
      },
      size: {
        sm: 'h-6 px-2',
        md: 'h-8 px-3',
        lg: 'h-10 px-4 text-[length:var(--tenon-text-body-size)] leading-none font-[number:var(--tenon-text-label-weight)] tracking-[var(--tenon-text-label-letter-spacing)]',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

const pressedClasses = 'border-border bg-secondary font-semibold text-foreground'

function Button({
  className,
  variant,
  size,
  pressed,
  asChild = false,
  type,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { pressed?: boolean; asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      data-slot="button"
      type={asChild ? type : (type ?? 'button')}
      aria-pressed={pressed}
      className={cn(buttonVariants({ variant, size }), pressed && pressedClasses, className)}
      {...props}
    />
  )
}

export { Button, buttonVariants }
