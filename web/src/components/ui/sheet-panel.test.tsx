import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SheetPanel } from '@/components/ui/sheet-panel'
import { Dropdown } from '@/components/ui/dropdown'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      <SheetPanel open={open} title="Acme" onClose={() => { setOpen(false); onClose() }} actions={<button>Log</button>}>
        <button>Inside</button>
      </SheetPanel>
    </>
  )
}

test('closed, nothing is in the page', () => {
  render(<Harness />)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('open, it is a labelled dialog with its title, actions and body, and focus moves in', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  const dialog = screen.getByRole('dialog', { name: 'Acme' })
  expect(dialog).toHaveAttribute('aria-modal', 'true')
  expect(screen.getByRole('button', { name: 'Log' })).toBeInTheDocument()
  expect(dialog).toHaveFocus()
})

test('Escape and Close both close it, and focus returns to what opened it', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  render(<Harness onClose={onClose} />)
  const opener = screen.getByRole('button', { name: 'Open it' })
  await user.click(opener)
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(opener).toHaveFocus()
  await user.click(opener)
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onClose).toHaveBeenCalledTimes(2)
})

test('clicking the scrim closes it', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  await user.click(document.querySelector('[data-slot="sheet-overlay"]')!)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Tab stays inside the sheet', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  const dialog = screen.getByRole('dialog')
  for (let i = 0; i < 6; i++) {
    await user.tab()
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
  }
})

test('Shift+Tab from the first item wraps to the last', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  await user.tab()
  expect(screen.getByRole('button', { name: 'Log' })).toHaveFocus()
  await user.tab({ shift: true })
  expect(screen.getByRole('button', { name: 'Inside' })).toHaveFocus()
})

test('Shift+Tab with the panel itself focused stays inside', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  await user.tab({ shift: true })
  expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
  expect(document.activeElement).not.toBe(screen.getByRole('dialog'))
})

test('a button that renders after opening is still trapped', async () => {
  const user = userEvent.setup()
  function Late() {
    const [more, setMore] = useState(false)
    return (
      <SheetPanel open title="Late" onClose={() => {}}>
        {more ? <button>Later</button> : <p>Nothing yet</p>}
        <input type="checkbox" aria-label="toggle" onChange={() => setMore(true)} />
      </SheetPanel>
    )
  }
  render(<><button>Outside</button><Late /></>)
  await user.click(screen.getByRole('checkbox', { name: 'toggle' }))
  expect(await screen.findByRole('button', { name: 'Later' })).toBeInTheDocument()
  for (let i = 0; i < 5; i++) {
    await user.tab()
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
  }
})

test('Escape inside an open Dropdown closes the menu, not the sheet', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  render(
    <SheetPanel open title="D" onClose={onClose}>
      <Dropdown aria-label="Pick" value="a" onChange={() => {}} options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]} />
    </SheetPanel>,
  )
  await user.click(screen.getByRole('button', { name: /Pick|Alpha/ }))
  expect(screen.getByRole('menuitemradio', { name: 'Beta' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menuitemradio', { name: 'Beta' })).toBeNull()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(onClose).not.toHaveBeenCalled()
})

test('an opener removed while open does not throw, and returnFocus is honoured', async () => {
  const user = userEvent.setup()
  function H({ give }: { give?: () => HTMLElement | null }) {
    const [open, setOpen] = useState(false)
    const [gone, setGone] = useState(false)
    return (
      <>
        {!gone && <button onClick={() => setOpen(true)}>Open it</button>}
        <button>Elsewhere</button>
        <SheetPanel open={open} title="T" onClose={() => setOpen(false)} returnFocus={give} actions={<button onClick={() => setGone(true)}>Drop</button>}>
          <p>x</p>
        </SheetPanel>
      </>
    )
  }
  const { unmount } = render(<H />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  await user.click(screen.getByRole('button', { name: 'Drop' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body).toHaveFocus()
  unmount()

  // Asked while the panel is still up, when the page behind it is hidden from the accessibility tree.
  render(<H give={() => screen.getByRole('button', { name: 'Elsewhere', hidden: true })} />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  await user.keyboard('{Escape}')
  expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus()
})

test('the page does not scroll while it is open, and does again after', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  expect(document.body.style.overflowY).toBe('hidden')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(document.body.style.overflowY).not.toBe('hidden'))
})

test('Escape while an input method is composing leaves it open', () => {
  render(<SheetPanel open title="IME" onClose={() => { throw new Error('closed') }}><input aria-label="Name" /></SheetPanel>)
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape', isComposing: true })
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

function Sized({ onWidthChange }: { onWidthChange?: (w: number) => void }) {
  return (
    <SheetPanel open title="W" onClose={() => {}} resizable storageKey="test-sheet-width" onWidthChange={onWidthChange}>
      <p>x</p>
    </SheetPanel>
  )
}

test('the handle moves the width from the keyboard, keeps it, and puts it back with Enter', async () => {
  localStorage.removeItem('test-sheet-width')
  const user = userEvent.setup()
  const onWidthChange = vi.fn()
  const { unmount } = render(<Sized onWidthChange={onWidthChange} />)
  const grip = screen.getByRole('separator', { name: 'Resize the panel' })
  expect(grip).toHaveAttribute('aria-valuenow', '440')
  // The panel takes focus as it opens; the handle is focused after that.
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus())
  grip.focus()
  await user.keyboard('{ArrowLeft}')
  expect(grip).toHaveAttribute('aria-valuenow', '456')
  expect(screen.getByRole('dialog').style.getPropertyValue('--sheet-width')).toBe('456px')
  await user.keyboard('{Shift>}{ArrowRight}{/Shift}')
  expect(grip).toHaveAttribute('aria-valuenow', '392')
  await user.keyboard('{Home}')
  expect(grip).toHaveAttribute('aria-valuenow', '340')
  expect(onWidthChange).toHaveBeenLastCalledWith(340)
  expect(localStorage.getItem('test-sheet-width')).toBe('340')
  unmount()
  render(<Sized />)
  const again = screen.getByRole('separator')
  expect(again).toHaveAttribute('aria-valuenow', '340')
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus())
  again.focus()
  await user.keyboard('{End}')
  expect(again).toHaveAttribute('aria-valuenow', '1200')
  await user.keyboard('{Enter}')
  expect(again).toHaveAttribute('aria-valuenow', '440')
  localStorage.removeItem('test-sheet-width')
})

test('a Modal opened from inside takes Escape first, and focus comes back into the sheet', async () => {
  const user = userEvent.setup()
  const { Modal, ModalContent, ModalHeader } = await import('@tiagopedras/tenon/react')
  function Nested() {
    const [form, setForm] = useState(false)
    return (
      <SheetPanel open title="S" onClose={() => { throw new Error('sheet closed') }}>
        <button onClick={() => setForm(true)}>Edit</button>
        <Modal open={form} onOpenChange={setForm}>
          <ModalContent><ModalHeader title="Form" /></ModalContent>
        </Modal>
      </SheetPanel>
    )
  }
  render(<Nested />)
  await user.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByRole('dialog', { name: 'Form' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Form' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'S' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus()
})
