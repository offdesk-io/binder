import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/* shadcn/ui's Input with Tenon's look. `md` is 40px, a Textarea's one-row
 * height; `sm` is 32px, a md Button's, for a control in a toolbar; `field` is
 * the tighter control a labelled Field draws. Invalid is aria-invalid, which
 * the `invalid` prop sets. */

/** The states every text control shares: placeholder, focus, disabled and invalid. */
const controlState = [
  'placeholder:text-faint-foreground',
  'focus-visible:border-border-accent focus-visible:bg-input-background-active focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ring',
  'disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground',
  'aria-invalid:focus-visible:outline-error-border',
].join(' ')

/** What a hover does to a control that can be edited. */
const controlHover = 'not-disabled:hover:border-border-hover not-disabled:hover:bg-input-background-hover'

/** Input's own: it hovers only when editable, and a read-only one is flat. */
const inputState = [
  'aria-invalid:not-focus-visible:border-error-border',
  '[&:not([readonly])]:not-disabled:hover:border-border-hover [&:not([readonly])]:not-disabled:hover:bg-input-background-hover',
  '[&[readonly]]:border-subtle [&[readonly]]:bg-muted [&[readonly]:focus-visible]:border-subtle [&[readonly]:focus-visible]:bg-muted',
].join(' ')

/** The look Input, Field's textarea and its select share. */
const controlBase = 'm-0 box-border block w-full border border-border bg-input-background font-body text-[length:var(--tenon-text-body-size)] text-foreground'

const inputVariants = cva([controlBase, controlState, inputState, '[&[type=search]]:appearance-none'], {
  variants: {
    size: {
      md: 'min-h-10 rounded-lg px-3 py-2 leading-relaxed',
      sm: 'min-h-8 rounded-default px-2 py-1 leading-[var(--tenon-text-body-line-height)]',
      field: 'rounded-default px-2 py-1.5 leading-[var(--tenon-text-body-line-height)]',
    },
  },
  defaultVariants: { size: 'md' },
})

const Input = React.forwardRef<
  HTMLInputElement,
  Omit<React.ComponentProps<'input'>, 'size' | 'ref'> & VariantProps<typeof inputVariants> & { invalid?: boolean }
>(function Input({ className, size, type = 'text', invalid, ...props }, ref) {
  return (
    <input
      ref={ref}
      data-slot="input"
      type={type}
      aria-invalid={invalid ? true : undefined}
      className={cn(inputVariants({ size }), className)}
      {...props}
    />
  )
})

export { Input, inputVariants, controlBase, controlState, controlHover }
