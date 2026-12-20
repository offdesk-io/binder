import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/* shadcn/ui's Alert with Tenon's tones and look. Warnings and errors are
 * announced (role "alert"); the quieter tones are a status, as in Tenon. */

const alertVariants = cva('flex flex-col gap-1 rounded-lg border px-3.5 py-3 text-foreground', {
  variants: {
    variant: {
      default: 'border-border bg-muted',
      info: 'border-info-border bg-info-subtle',
      success: 'border-success-border bg-success-subtle',
      warning: 'border-warning-border bg-warning-subtle',
      destructive: 'border-error-border bg-error-subtle',
    },
  },
  defaultVariants: { variant: 'default' },
})

const titleTone = {
  default: '',
  info: 'text-info-text',
  success: 'text-success-text',
  warning: 'text-warning-text',
  destructive: 'text-error-text',
} as const

type AlertVariant = NonNullable<VariantProps<typeof alertVariants>['variant']>

const AlertTone = React.createContext<AlertVariant>('default')

function Alert({ className, variant, ...props }: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  const tone = variant ?? 'default'
  return (
    <AlertTone.Provider value={tone}>
      <div
        data-slot="alert"
        role={tone === 'warning' || tone === 'destructive' ? 'alert' : 'status'}
        className={cn(alertVariants({ variant }), className)}
        {...props}
      />
    </AlertTone.Provider>
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<'div'>) {
  const tone = React.useContext(AlertTone)
  return <div data-slot="alert-title" className={cn('font-label text-body font-semibold', titleTone[tone], className)} {...props} />
}

function AlertDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-description" className={cn('font-body-sm text-body-sm leading-relaxed text-muted-foreground', className)} {...props} />
}

function AlertActions({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-actions" className={cn('mt-1 flex flex-wrap gap-2', className)} {...props} />
}

export { Alert, AlertTitle, AlertDescription, AlertActions }
