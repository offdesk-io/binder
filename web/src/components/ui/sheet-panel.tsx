import * as React from 'react'
import { RiCloseLine } from '@remixicon/react'
import { cn } from '@/lib/utils'
import { Button } from '@tiagopedras/tenon/react'
import { lastTabbable } from '@/components/ui/modal'
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { clampWidth, endResize, gripHandlers, storedWidth } from '@/components/ui/sheet-resize'

/* Binder's side panel, on the shadcn Sheet from the right: a head with the
 * title, a slot for tools, any actions and Close, and a body that scrolls
 * under it. Base UI brings the focus trap, Escape, a click on the scrim, the
 * scroll lock and hiding the page from a screen reader; a Modal or a menu
 * opened from inside sits over it and takes Escape and Tab while it is up.
 * Binder adds:
 *
 * - Focus. The panel has it on open. On close it goes to `returnFocus()`,
 *   for an opener that may have been replaced, else to what had it before.
 * - Shift+Tab from the panel goes to its last control.
 * - Escape mid-composition in an input method cancels the composition only.
 * - `resizable`: a handle on the left edge drags the width and moves it from
 *   the keyboard (sheet-resize.ts), kept under `storageKey`. The width
 *   chosen is fitted to the window, always leaving a strip of page to click.
 * - Under 768px it is the whole screen, with the tools on a second row.
 *
 * The panel carries data-slot="sheet-content", so a global shortcut can tell
 * one is open. */

const DEFAULT_WIDTH = 440

/* The element in the head that content inside the panel can portal its tools
 * into, so they stay put while the body scrolls. Undefined outside a panel;
 * null while the panel has not yet attached the element. */
const ToolsSlot = React.createContext<HTMLElement | null | undefined>(undefined)

/** The panel head's tools slot, for `createPortal`. Undefined outside a panel, null for the first render inside one. */
const useSheetTools = () => React.useContext(ToolsSlot)

interface SheetPanelProps {
  open: boolean
  /** Shown in the head and read out as the dialog's name. */
  title: React.ReactNode
  onClose: () => void
  /** Buttons in the head, before Close. */
  actions?: React.ReactNode
  children: React.ReactNode
  /** Where focus goes on close, if not back to what had it on open (for an opener that may be gone). */
  returnFocus?: () => HTMLElement | null
  className?: string
  /** A handle on the left edge that drags the width, and moves it from the keyboard. */
  resizable?: boolean
  /** The width with nothing chosen yet, and what double-click or Enter on the handle puts back. Default 440. */
  defaultWidth?: number
  /** The narrowest and widest a drag goes. Default 340 and 1200. */
  minWidth?: number
  maxWidth?: number
  /** localStorage key the dragged width is kept under, so it outlasts a reload. */
  storageKey?: string
  /** Told the width when a drag ends, or a key or double-click moves it. */
  onWidthChange?: (width: number) => void
  /** The handle's name for a screen reader. Default 'Resize the panel'. */
  resizeLabel?: string
}

function SheetPanel({
  open, title, onClose, actions, children, returnFocus, className, resizable, defaultWidth, minWidth = 340,
  maxWidth = 1200, storageKey, onWidthChange, resizeLabel = 'Resize the panel',
}: SheetPanelProps) {
  const panel = React.useRef<HTMLDivElement>(null)
  const before = React.useRef<HTMLElement | null>(null)
  const [tools, setTools] = React.useState<HTMLElement | null>(null)
  // Read through a ref so a parent that passes a new function every render is still the one asked on close.
  const giveBack = React.useRef(returnFocus)
  giveBack.current = returnFocus
  React.useEffect(() => (open ? endResize : undefined), [open])

  // What had focus as it opened, read while rendering, before the panel takes it.
  const wasOpen = React.useRef(false)
  if (open && !wasOpen.current) before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  wasOpen.current = open

  // A width is set only when one is asked for. Resizable, it is the one kept from the last drag, else the default,
  // held between the two limits.
  const reset = clampWidth(defaultWidth ?? DEFAULT_WIDTH, minWidth, maxWidth)
  const drawn = resizable ? clampWidth(storedWidth(storageKey) ?? reset, minWidth, maxWidth) : defaultWidth
  const style = drawn === undefined ? undefined : ({
    '--sheet-width': `${drawn}px`,
    ...(resizable ? { '--sheet-min-width': `${minWidth}px` } : null),
  } as React.CSSProperties)

  return (
    <Sheet
      open={open}
      onOpenChange={(o, details) => {
        if (o) return
        // Escape mid-composition belongs to the input method.
        if (details.reason === 'escape-key' && details.event.isComposing) { details.cancel(); return }
        onClose()
      }}
    >
      <SheetContent
        ref={panel}
        side="right"
        showCloseButton={false}
        aria-modal="true"
        style={style}
        className={cn(
          'max-w-[100vw] gap-0 outline-none data-[side=right]:sm:max-w-none max-md:data-[side=right]:w-full max-md:data-[side=right]:border-l-0',
          resizable
            ? 'data-[side=right]:w-[min(var(--sheet-width),max(var(--sheet-min-width),100vw_-_7rem))]'
            : 'data-[side=right]:w-[var(--sheet-width,440px)]',
          className,
        )}
        initialFocus={panel}
        finalFocus={() => [giveBack.current?.(), before.current].find((el) => el?.isConnected) ?? false}
        onKeyDown={(e) => {
          if (e.key === 'Tab' && e.shiftKey && e.target === panel.current) {
            const last = lastTabbable(panel.current)
            if (last) { e.preventDefault(); last.focus() }
          }
        }}
      >
        <div data-slot="sheet-header" className="flex flex-wrap items-center gap-2 pt-5 pr-4 pb-3 pl-6">
          <SheetTitle className="min-w-0 flex-[1_1_auto] truncate font-heading text-lg">{title}</SheetTitle>
          <div
            ref={setTools}
            data-slot="sheet-tools"
            className="flex flex-[0_1_auto] flex-wrap items-center gap-1.5 empty:hidden max-md:order-3 max-md:flex-[1_1_100%]"
          />
          <div data-slot="sheet-actions" className="flex flex-none items-center gap-1.5">
            {actions}
            <SheetClose render={<Button variant="ghost" size="icon-sm" aria-label="Close" className="bg-secondary" />}>
              <RiCloseLine />
            </SheetClose>
          </div>
        </div>
        <ToolsSlot.Provider value={tools}>
          {/* A flex column, whose children would otherwise size to their longest unbroken text and push past the
              right edge. */}
          <div
            data-slot="sheet-body"
            className="flex flex-[1_1_auto] flex-col gap-6 overflow-y-auto overscroll-contain px-4 pt-2 pb-8 [overflow-wrap:break-word] *:max-w-full *:min-w-0"
          >
            {children}
          </div>
        </ToolsSlot.Provider>
        {/* Last in the panel so Tab reaches the head's buttons first; it is drawn on the left edge wherever it
            sits. A strip wider than the line it draws, so it is easy to catch. */}
        {resizable ? (
          <div
            data-slot="sheet-grip"
            role="separator"
            aria-orientation="vertical"
            aria-label={resizeLabel}
            aria-valuenow={drawn}
            aria-valuemin={minWidth}
            aria-valuemax={maxWidth}
            tabIndex={0}
            title="Drag to resize, double-click to reset"
            className={cn(
              'absolute inset-y-0 -left-[3px] z-2 w-[9px] cursor-col-resize touch-none outline-none max-md:hidden',
              'after:absolute after:inset-y-0 after:left-[3px] after:w-[3px] after:bg-transparent after:transition-[background] after:duration-120 after:ease-[ease]',
              'hover:after:bg-primary data-active:after:bg-primary focus-visible:after:bg-ring motion-reduce:after:transition-none',
            )}
            {...gripHandlers({ min: minWidth, max: maxWidth, reset, storageKey, onChange: onWidthChange })}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

export { SheetPanel, useSheetTools }
