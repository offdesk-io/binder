import * as React from 'react'
import { cn } from '@/lib/utils'
import { controlBase, controlHover, controlState } from '@/components/ui/input'

/* A labelled control, as Tenon's Field drew it: an overline label, the
 * control, and a note under it that is the hint, or the error when there is
 * one. Give it `multiline` for a textarea or `select` for a native select.
 * FieldGroup and FieldLabel are the same wrapper and label for a control
 * that is not an input, such as a segmented control. */

function FieldGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="field" className={cn('flex flex-col gap-1 [&[hidden]]:hidden', className)} {...props} />
}

function FieldLabel({ as: Tag = 'span', className, ...props }: React.HTMLAttributes<HTMLElement> & { as?: React.ElementType; htmlFor?: string }) {
  return (
    <Tag
      data-slot="field-label"
      className={cn('font-overline text-overline text-faint-foreground [text-transform:var(--tenon-text-overline-case)]', className)}
      {...props}
    />
  )
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 right-2 size-3 -translate-y-1/2 text-icon-subtle peer-disabled:text-disabled-foreground"
    >
      <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

interface Shared {
  label: React.ReactNode
  /** Sits under the control. Replaced by `error` when there is one. */
  hint?: React.ReactNode
  /** Present means invalid. The text is announced, not just coloured. */
  error?: React.ReactNode
  required?: boolean
  className?: string
}

type FieldProps = Shared &
  (
    | ({ multiline?: false; select?: false } & Omit<React.ComponentProps<'input'>, 'required' | 'className'>)
    | ({ multiline: true; select?: false } & Omit<React.ComponentProps<'textarea'>, 'required' | 'className'>)
    | ({ select: true; multiline?: false } & Omit<React.ComponentProps<'select'>, 'required' | 'className' | 'multiple' | 'size'>)
  )

const fieldControl = cn(controlBase, controlState, controlHover, 'aria-invalid:border-error-border rounded-default px-2 py-1.5 leading-[var(--tenon-text-body-line-height)]')

function Field({ label, hint, error, required, className, ...rest }: FieldProps) {
  const id = React.useId()
  const noteId = `${id}-note`
  const { multiline, select, ...control } = rest as { multiline?: boolean; select?: boolean } & Record<string, unknown>
  const note = error ?? hint
  const shared = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': note ? noteId : undefined,
    required,
    ...control,
  }
  return (
    <FieldGroup className={className}>
      <FieldLabel as="label" htmlFor={id}>
        {label}
        {required && <span aria-hidden="true" className="ml-0.5 text-error-text">*</span>}
      </FieldLabel>
      {select ? (
        <span className="relative block">
          <select
            data-slot="field-control"
            {...(shared as React.ComponentProps<'select'>)}
            className={cn(fieldControl, 'peer inline-block cursor-pointer appearance-none pr-6 text-ellipsis disabled:cursor-not-allowed')}
          />
          <Chevron />
        </span>
      ) : multiline ? (
        <textarea
          data-slot="field-control"
          {...(shared as React.ComponentProps<'textarea'>)}
          className={cn(fieldControl, 'min-h-16 resize-y')}
        />
      ) : (
        <input data-slot="field-control" {...(shared as React.ComponentProps<'input'>)} className={fieldControl} />
      )}
      {note && (
        <span
          id={noteId}
          className={cn(
            'font-caption text-[length:var(--tenon-text-caption-size)] leading-[var(--tenon-text-caption-line-height)] text-muted-foreground',
            error && 'text-error-text',
          )}
        >
          {note}
        </span>
      )}
    </FieldGroup>
  )
}

export { Field, FieldGroup, FieldLabel }
export type { FieldProps }
