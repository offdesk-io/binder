import * as React from 'react'
import { RiCloseLine } from '@remixicon/react'
import { cn } from '@/lib/utils'
import { Button } from '@tiagopedras/tenon/react'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

/* Binder's form box, on the shadcn Dialog: a head with the title and a close
 * button, a body that scrolls, and a footer that does not. Base UI brings the
 * focus trap, Escape, a click on the scrim, the scroll lock and hiding the
 * page from a screen reader. Binder adds:
 *
 * - Focus. A field inside that took focus as it mounted (autoFocus) keeps
 *   it; otherwise the box itself has it, not its first button. On close it
 *   goes back to what had it before. When that was inside a box that has
 *   closed since (a picker that opens this one), it goes to what opened that
 *   one.
 * - Shift+Tab from the box goes to its last control.
 * - ⌘↵ or Ctrl↵ from a text field calls `onSubmitKey`, never from a button.
 * - Sizes: sm 400px and md 560px; on a phone the box takes the width. */

type FocusReturn = { opener: HTMLElement | null; fallback: HTMLElement | null }
/** Where each open box's focus goes back to, by its popup element. */
const records = new WeakMap<Element, FocusReturn>()
const OpenerContext = React.createContext<React.RefObject<FocusReturn> | null>(null)

function Modal({ open, ...props }: React.ComponentProps<typeof Dialog>) {
  const record = React.useRef<FocusReturn>({ opener: null, fallback: null })
  const wasOpen = React.useRef(false)
  // Read while rendering, before the popup mounts and an autoFocus field inside takes focus.
  if (open && !wasOpen.current) {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const host = active?.closest('[data-slot="dialog-content"]')
    record.current = { opener: active, fallback: host ? records.get(host)?.opener ?? null : null }
  }
  wasOpen.current = !!open
  return (
    <OpenerContext.Provider value={record}>
      <Dialog open={open} {...props} />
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

const TABBABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),summary,[tabindex]'

/** The last thing Tab reaches in a box: what Shift+Tab from the box itself goes to. The sheet panel uses it too. */
function lastTabbable(box: HTMLElement): HTMLElement | undefined {
  const all = Array.from(box.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute('data-base-ui-focus-guard') && el.getAttribute('aria-hidden') !== 'true',
  )
  // jsdom lays nothing out, so when no control reports a box the test is skipped.
  const shown = all.filter((el) => el.getClientRects().length > 0)
  const list = shown.length ? shown : all
  return list[list.length - 1]
}

const SIZES = { sm: 'sm:max-w-[400px]', md: 'sm:max-w-[560px]' }

function ModalContent({
  className,
  size = 'md',
  onSubmitKey,
  children,
  ...props
}: Omit<React.ComponentProps<typeof DialogContent>, 'initialFocus' | 'finalFocus' | 'showCloseButton'> & {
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
    <DialogContent
      ref={setBox}
      showCloseButton={false}
      className={cn('flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0', SIZES[size], className)}
      initialFocus={() => {
        // A field that focused itself as it mounted keeps it; otherwise the box has it.
        const active = document.activeElement
        if (box.current && active instanceof HTMLElement && active !== box.current && box.current.contains(active)) return active
        return box.current
      }}
      finalFocus={() => {
        const r = record?.current
        return [r?.opener, r?.fallback].find((el) => el?.isConnected) ?? false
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
    </DialogContent>
  )
}

/** The head: the title, a quieter subtitle under it, whatever sits at its end, and the close button. */
function ModalHeader({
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
    <div data-slot="dialog-header" className={cn('flex items-start gap-2 px-6 pt-6 pb-4', className)} {...props}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 self-center">
        <DialogTitle className="[overflow-wrap:anywhere]">{title}</DialogTitle>
        {subtitle && <DialogDescription render={<div />}>{subtitle}</DialogDescription>}
      </div>
      {end}
      {closeButton && (
        <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label="Close" className="-mt-1 -mr-2 bg-secondary" />}>
          <RiCloseLine />
        </DialogClose>
      )}
    </div>
  )
}

function ModalBody({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="dialog-body" className={cn('min-h-0 flex-1 overflow-y-auto px-6 pb-6', className)} {...props} />
}

/** Pinned under the body, right-aligned, so the answer never scrolls away. */
function ModalFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-wrap items-end justify-end gap-2 border-t bg-muted/50 px-6 py-4', className)}
      {...props}
    />
  )
}

export { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, lastTabbable }
