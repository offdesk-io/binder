import * as React from 'react'
import { cn } from '@/lib/utils'

/* A sheet's body in two columns: the
 * record's own sections on the left and what hangs off it on the right, side
 * by side once the box is 700px wide and stacked under that, in the same
 * order either way. The box is its own container, so a sheet dragged wider
 * gets its second column without the window changing. */
function SheetFields({ side, className, children, ...props }: React.ComponentProps<'div'> & { side?: React.ReactNode }) {
  return (
    <div data-slot="sheet-fields" className={cn('@container/sheet-fields min-w-0', className)} {...props}>
      <div className="flex flex-col gap-6 @min-[700px]/sheet-fields:flex-row @min-[700px]/sheet-fields:items-start">
        <div data-slot="sheet-fields-main" className="flex min-w-0 flex-col gap-6 @min-[700px]/sheet-fields:flex-[1.15_1_0]">
          {children}
        </div>
        {side != null && side !== false ? (
          <div data-slot="sheet-fields-side" className="flex min-w-0 flex-col gap-6 @min-[700px]/sheet-fields:flex-[1_1_0]">
            {side}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** A small muted label over any control or value: a slider, a link, a row of badges. */
function SheetField({ label, className, children, ...props }: Omit<React.ComponentProps<'div'>, 'title'> & { label: React.ReactNode }) {
  return (
    <div data-slot="sheet-field" className={cn('flex min-w-0 flex-col gap-1.5 text-sm', className)} {...props}>
      <span data-slot="sheet-field-label" className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

/** Fields two to a row, half each, at every width; a third wraps to the next row. */
function SheetFieldRow({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-field-row" className={cn('grid grid-cols-2 gap-x-4 gap-y-3 [&_[data-slot=sheet-field]]:gap-0.5', className)} {...props} />
}

export { SheetFields, SheetField, SheetFieldRow }
