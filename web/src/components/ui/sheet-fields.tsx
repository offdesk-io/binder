import * as React from 'react'
import { cn } from '@/lib/utils'
import { FieldGroup, FieldLabel } from '@/components/ui/field'

/* A sheet's body in two columns, as Tenon's DrawerFields drew it: the
 * record's own sections on the left and what hangs off it on the right, side
 * by side once the box is 700px wide and stacked under that, in the same
 * order either way. The box is its own container, so a sheet dragged wider
 * gets its second column without the window changing. */
function SheetFields({ side, className, children, ...props }: React.ComponentProps<'div'> & { side?: React.ReactNode }) {
  return (
    <div data-slot="sheet-fields" className={cn('@container/sheet-fields min-w-0', className)} {...props}>
      <div className="flex flex-col gap-6 @min-[700px]/sheet-fields:flex-row @min-[700px]/sheet-fields:items-start">
        <div data-slot="sheet-fields-main" className="flex min-w-0 flex-col gap-3 @min-[700px]/sheet-fields:flex-[1.15_1_0]">
          {children}
        </div>
        {side != null && side !== false ? (
          <div data-slot="sheet-fields-side" className="flex min-w-0 flex-col gap-3 @min-[700px]/sheet-fields:flex-[1_1_0]">
            {side}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** A label over any control or value: a slider, a link, a row of badges. It wears Field's label. */
function SheetField({ label, children, ...props }: Omit<React.ComponentProps<'div'>, 'title'> & { label: React.ReactNode }) {
  return (
    <FieldGroup {...props}>
      <FieldLabel>{label}</FieldLabel>
      {children}
    </FieldGroup>
  )
}

/** Two fields side by side, half each, at every width. A third wraps to a second row. */
function SheetFieldRow({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-field-row" className={cn('grid grid-cols-2 gap-2.5', className)} {...props} />
}

export { SheetFields, SheetField, SheetFieldRow }
