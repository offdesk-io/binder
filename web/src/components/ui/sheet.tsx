import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { lastTabbable } from '@/components/ui/dialog'
import { clampWidth, endResize, gripHandlers, storedWidth } from '@/components/ui/sheet-resize'

/* shadcn/ui's Sheet, from the right, with the look and behaviour of Tenon's
 * Drawer: a panel over a scrim, a head with the title, a slot for tools,
 * any actions and Close, and a body that scrolls under it. Radix brings the
 * focus trap, Escape, a click on the scrim, the scroll lock and hiding the
 * page from a screen reader; a Dialog or a menu opened from inside sits over
 * it and takes Escape and Tab while it is up. Kept from Tenon:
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

/* The element in the head that content inside the sheet can portal its tools
 * into, so they stay put while the body scrolls. Undefined outside a sheet;
 * null while the sheet has not yet attached the element. */
const ToolsSlot = React.createContext<HTMLElement | null | undefined>(undefined)

/** The sheet head's tools slot, for `createPortal`. Undefined outside a sheet, null for the first render inside one. */
const useSheetTools = () => React.useContext(ToolsSlot)

interface SheetProps {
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

function Sheet({
  open, title, onClose, actions, children, returnFocus, className, resizable, defaultWidth, minWidth = 340,
  maxWidth = 1200, storageKey, onWidthChange, resizeLabel = 'Resize the panel',
}: SheetProps) {
  const panel = React.useRef<HTMLDivElement>(null)
  const before = React.useRef<HTMLElement | null>(null)
  const [tools, setTools] = React.useState<HTMLElement | null>(null)
  // Read through a ref so a parent that passes a new function every render is still the one asked on close.
  const giveBack = React.useRef(returnFocus)
  giveBack.current = returnFocus
  React.useEffect(() => (open ? endResize : undefined), [open])

  // A width is set only when one is asked for. Resizable, it is the one kept from the last drag, else the default,
  // held between the two limits.
  const reset = clampWidth(defaultWidth ?? DEFAULT_WIDTH, minWidth, maxWidth)
  const drawn = resizable ? clampWidth(storedWidth(storageKey) ?? reset, minWidth, maxWidth) : defaultWidth
  const style = drawn === undefined ? undefined : ({
    '--sheet-width': `${drawn}px`,
    ...(resizable ? { '--sheet-min-width': `${minWidth}px` } : null),
  } as React.CSSProperties)

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="sheet-overlay"
          className="fixed inset-0 z-30 bg-overlay animate-sheet-scrim-in motion-reduce:animate-none"
        />
        <DialogPrimitive.Content
          ref={panel}
          data-slot="sheet-content"
          aria-modal="true"
          style={style}
          className={cn(
            'fixed top-0 right-0 z-31 flex h-full max-w-[100vw] flex-col border-l border-l-border bg-card text-foreground shadow-overlay outline-none',
            'animate-sheet-in motion-reduce:animate-none max-md:w-full max-md:border-l-0',
            resizable
              ? 'w-[min(var(--sheet-width),max(var(--sheet-min-width),100vw_-_var(--tenon-dimension-1400)))]'
              : 'w-[var(--sheet-width,440px)]',
            className,
          )}
          onOpenAutoFocus={(e) => {
            // Radix would focus the first button; Tenon focused the panel.
            e.preventDefault()
            before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
            panel.current?.focus()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            ;[giveBack.current?.(), before.current].find((el) => el?.isConnected)?.focus()
          }}
          onEscapeKeyDown={(e) => {
            if (e.isComposing) e.preventDefault()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Tab' && e.shiftKey && e.target === panel.current) {
              const last = lastTabbable(panel.current)
              if (last) { e.preventDefault(); last.focus() }
            }
          }}
        >
          <div data-slot="sheet-header" className="flex flex-wrap items-center gap-2 border-b border-b-border px-3.5 py-3">
            <DialogPrimitive.Title
              data-slot="sheet-title"
              className="m-0 min-w-0 flex-[1_1_auto] truncate font-[family-name:var(--tenon-text-heading-5-family)] text-[length:var(--tenon-text-heading-5-size)] leading-[var(--tenon-text-heading-5-line-height)] font-[number:var(--tenon-text-heading-5-weight)]"
            >
              {title}
            </DialogPrimitive.Title>
            <div
              ref={setTools}
              data-slot="sheet-tools"
              className="flex flex-[0_1_auto] flex-wrap items-center gap-1.5 empty:hidden max-md:order-3 max-md:flex-[1_1_100%]"
            />
            <div data-slot="sheet-actions" className="flex flex-none items-center gap-1.5">
              {actions}
              <DialogPrimitive.Close asChild>
                <Button size="sm" variant="ghost">Close</Button>
              </DialogPrimitive.Close>
            </div>
          </div>
          <ToolsSlot.Provider value={tools}>
            {/* A flex column, whose children would otherwise size to their longest unbroken text and push past the
                right edge. */}
            <div
              data-slot="sheet-body"
              className="flex flex-[1_1_auto] flex-col gap-3 overflow-y-auto overscroll-contain px-3.5 pt-3 pb-8 [overflow-wrap:break-word] *:max-w-full *:min-w-0"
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
                'absolute inset-y-0 left-[calc(-1*var(--tenon-dimension-037))] z-2 w-[calc(3*var(--tenon-dimension-037))] cursor-col-resize touch-none outline-none max-md:hidden',
                'after:absolute after:inset-y-0 after:left-(--tenon-dimension-037) after:w-(--tenon-dimension-037) after:bg-transparent after:transition-[background] after:duration-120 after:ease-[ease]',
                'hover:after:bg-primary data-active:after:bg-primary focus-visible:after:bg-ring motion-reduce:after:transition-none',
              )}
              {...gripHandlers({ min: minWidth, max: maxWidth, reset, storageKey, onChange: onWidthChange })}
            />
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

export { Sheet, useSheetTools }
