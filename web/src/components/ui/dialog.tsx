import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

/* shadcn/ui's Dialog with the look and behaviour of Tenon's Modal: a box
 * over a scrim, a head with the title and a close button, a body that
 * scrolls, and a footer that does not. Radix brings the focus trap, Escape,
 * a click on the scrim, the scroll lock and hiding the page from a screen
 * reader. Kept from Tenon:
 *
 * - Focus. A field inside that took focus as it mounted (autoFocus) keeps
 *   it; otherwise the box itself has it, not its first button. On close it
 *   goes back to what had it before, which Radix only does for a Trigger.
 *   When that was inside a dialog that has closed since (a picker that opens
 *   this one), it goes to what opened that one.
 * - Shift+Tab from the box goes to its last control, where Radix would send
 *   focus out and back to the box.
 * - ⌘↵ or Ctrl↵ from a text field calls `onSubmitKey`, never from a button.
 * - Sizes: sm 400px and md 560px. Under 700px the scrim's padding
 *   halves and the box takes the width.
 *
 * The scrim carries `tenon-modal` while Tenon's Drawer remains: the Drawer
 * stands aside from Escape and Tab while one is in the page. */

type FocusReturn = { opener: HTMLElement | null; fallback: HTMLElement | null }
/** Where each open dialog's focus goes back to, by its content element. */
const records = new WeakMap<Element, FocusReturn>()
const OpenerContext = React.createContext<React.MutableRefObject<FocusReturn> | null>(null)

function Dialog({ open, ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const record = React.useRef<FocusReturn>({ opener: null, fallback: null })
  const wasOpen = React.useRef(false)
  // Read while rendering, before the content mounts and an autoFocus field inside takes focus.
  if (open && !wasOpen.current) {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const host = active?.closest('[data-slot="dialog-content"]')
    record.current = { opener: active, fallback: host ? records.get(host)?.opener ?? null : null }
  }
  wasOpen.current = !!open
  return (
    <OpenerContext.Provider value={record}>
      <DialogPrimitive.Root data-slot="dialog" open={open} {...props} />
    </OpenerContext.Provider>
  )
}

/** A field you type prose into. A checkbox, a select or a button is not one. */
const TEXT_INPUT = ['text', 'search', 'url', 'email', 'tel', 'password', 'number', 'date']
function isTextField(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLTextAreaElement || el.isContentEditable) return true
  return el instanceof HTMLInputElement && TEXT_INPUT.includes((el.type || 'text').toLowerCase())
}

const TABBABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]'

/** The last thing Tab reaches in the box: what Shift+Tab from the box itself goes to, as Tenon's did. */
function lastTabbable(box: HTMLElement): HTMLElement | undefined {
  const all = Array.from(box.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => el.tabIndex >= 0)
  // jsdom lays nothing out, so when no control reports a box the test is skipped.
  const shown = all.filter((el) => el.getClientRects().length > 0)
  const list = shown.length ? shown : all
  return list[list.length - 1]
}

const SIZES = { sm: 'w-[min(400px,100%)]', md: 'w-[min(560px,100%)]' }

function DialogContent({
  className,
  size = 'md',
  onSubmitKey,
  children,
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Content>, 'onOpenAutoFocus' | 'onCloseAutoFocus'> & {
  size?: keyof typeof SIZES
  /** ⌘↵ or Ctrl↵ from a text field inside. */
  onSubmitKey?: () => void
}) {
  const record = React.useContext(OpenerContext)
  const box = React.useRef<HTMLDivElement | null>(null)
  const setBox = React.useCallback((el: HTMLDivElement | null) => {
    if (box.current) records.delete(box.current)
    box.current = el
    if (el && record) records.set(el, record.current)
  }, [record])
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="dialog-overlay"
        className={cn(
          'tenon-modal fixed inset-0 z-80 flex items-center justify-center p-6 max-[700.98px]:p-3',
          'before:absolute before:inset-0 before:bg-overlay before:opacity-0 before:animate-overlay-in motion-reduce:before:animate-none motion-reduce:before:opacity-100',
        )}
      >
        <DialogPrimitive.Content
          ref={setBox}
          data-slot="dialog-content"
          className={cn(
            'relative box-border flex max-h-full flex-col overflow-hidden rounded-xl border border-border bg-card text-foreground opacity-0 shadow-modal outline-none',
            'animate-dialog-in motion-reduce:animate-none motion-reduce:opacity-100',
            SIZES[size],
            className,
          )}
          onOpenAutoFocus={(e) => {
            // Radix would focus the first button; Tenon focused the box.
            e.preventDefault()
            box.current?.focus()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            const r = record?.current
            ;[r?.opener, r?.fallback].find((el) => el?.isConnected)?.focus()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Tab' && e.shiftKey && e.target === box.current) {
              const last = lastTabbable(box.current)
              if (last) { e.preventDefault(); last.focus() }
              return
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && onSubmitKey && isTextField(e.target)) {
              e.preventDefault()
              onSubmitKey()
            }
          }}
          {...props}
        >
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Overlay>
    </DialogPrimitive.Portal>
  )
}

/** The head: the title, a quieter subtitle under it, whatever sits at its end, and the close button. */
function DialogHeader({
  title,
  subtitle,
  end,
  closeButton = true,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'title'> & {
  title: React.ReactNode
  subtitle?: React.ReactNode
  end?: React.ReactNode
  closeButton?: boolean
}) {
  return (
    <div data-slot="dialog-header" className={cn('flex items-center gap-2 border-b border-b-subtle px-3.5 py-3', className)} {...props}>
      <div className="min-w-0 flex-1 self-start">
        <DialogPrimitive.Title
          data-slot="dialog-title"
          className="m-0 font-[family-name:var(--tenon-text-heading-5-family)] text-[length:var(--tenon-text-heading-5-size)] leading-[var(--tenon-text-heading-5-line-height)] font-[number:var(--tenon-text-heading-5-weight)] [overflow-wrap:anywhere]"
        >
          {title}
        </DialogPrimitive.Title>
        {subtitle && (
          <DialogPrimitive.Description
            data-slot="dialog-description"
            asChild
          >
            <div className="mt-0.5 font-caption text-[length:var(--tenon-text-caption-size)] leading-relaxed text-faint-foreground">{subtitle}</div>
          </DialogPrimitive.Description>
        )}
      </div>
      {end}
      {closeButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="ghost" size="sm" aria-label="Close" className="aspect-square px-0">×</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogBody({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="dialog-body" className={cn('min-h-0 flex-1 overflow-y-auto p-4', className)} {...props} />
}

/** Pinned under the body, right-aligned, so the answer never scrolls away. */
function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-wrap items-end justify-end gap-2 border-t border-t-subtle bg-background px-3.5 py-3', className)}
      {...props}
    />
  )
}

export { Dialog, DialogContent, DialogHeader, DialogBody, DialogFooter }
