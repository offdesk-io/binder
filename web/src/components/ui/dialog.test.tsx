import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { Dropdown } from '@/components/ui/dropdown'
import { SegmentedControl } from '@/components/ui/segmented-control'

function Box({ autoFocus = false, onSubmitKey, children }: { autoFocus?: boolean; onSubmitKey?: () => void; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onSubmitKey={onSubmitKey}>
          <DialogHeader title="Edit" subtitle="A quieter line" />
          <DialogBody>
            <input aria-label="Name" autoFocus={autoFocus} />
            {children}
          </DialogBody>
          <DialogFooter><button>Save</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

test('a dialog named by its title and described by its subtitle, with the box focused', async () => {
  const user = userEvent.setup()
  render(<Box />)
  await user.click(screen.getByRole('button', { name: 'Open' }))
  const dialog = screen.getByRole('dialog', { name: 'Edit' })
  expect(dialog).toHaveAccessibleDescription('A quieter line')
  expect(dialog).toHaveFocus()
})

test('a field that took focus as it mounted keeps it', async () => {
  const user = userEvent.setup()
  render(<Box autoFocus />)
  await user.click(screen.getByRole('button', { name: 'Open' }))
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
})

test('Escape, the close button and the scrim close it, and focus goes back to the opener', async () => {
  const user = userEvent.setup()
  render(<Box />)
  const opener = screen.getByRole('button', { name: 'Open' })
  await user.click(opener)
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(opener).toHaveFocus()
  await user.click(opener)
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(opener).toHaveFocus()
  await user.click(opener)
  await user.click(document.querySelector('[data-slot="dialog-overlay"]')!)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Tab stays inside, and skips the hidden inputs a segmented control adds in a form', async () => {
  const user = userEvent.setup()
  render(
    <Box>
      <form><SegmentedControl aria-label="View" value="a" onChange={() => {}} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} /></form>
    </Box>,
  )
  await user.click(screen.getByRole('button', { name: 'Open' }))
  const order = []
  for (let i = 0; i < 5; i++) {
    await user.tab()
    order.push(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent)
  }
  expect(order).toEqual(['Close', 'Name', 'A', 'Save', 'Close'])
})

test('Shift+Tab from the box goes to its last control', async () => {
  const user = userEvent.setup()
  render(<Box />)
  await user.click(screen.getByRole('button', { name: 'Open' }))
  await user.tab({ shift: true })
  expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus()
})

test('⌘↵ from a text field calls onSubmitKey; from a button it does not', async () => {
  const user = userEvent.setup()
  const onSubmitKey = vi.fn()
  render(<Box autoFocus onSubmitKey={onSubmitKey} />)
  await user.click(screen.getByRole('button', { name: 'Open' }))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  expect(onSubmitKey).toHaveBeenCalledTimes(1)
  screen.getByRole('button', { name: 'Save' }).focus()
  await user.keyboard('{Control>}{Enter}{/Control}')
  expect(onSubmitKey).toHaveBeenCalledTimes(1)
})

test('Escape in an open dropdown closes the menu and leaves the dialog open', async () => {
  const user = userEvent.setup()
  render(
    <Box>
      <Dropdown aria-label="Pick" value="a" onChange={() => {}} options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]} />
    </Box>,
  )
  await user.click(screen.getByRole('button', { name: 'Open' }))
  await user.click(screen.getByRole('button', { name: 'Pick' }))
  expect(screen.getByRole('menuitemradio', { name: 'Beta' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

test('a dialog opened from a picker that has closed gives focus back to what opened the picker', async () => {
  const user = userEvent.setup()
  function Chain() {
    const [step, setStep] = useState<'none' | 'picker' | 'form'>('none')
    return (
      <>
        <button onClick={() => setStep('picker')}>Add</button>
        <Dialog open={step === 'picker'} onOpenChange={(o) => { if (!o) setStep('none') }}>
          <DialogContent><DialogHeader title="Picker" /><DialogBody><button onClick={() => setStep('form')}>Acme</button></DialogBody></DialogContent>
        </Dialog>
        <Dialog open={step === 'form'} onOpenChange={(o) => { if (!o) setStep('none') }}>
          <DialogContent><DialogHeader title="Form" /></DialogContent>
        </Dialog>
      </>
    )
  }
  render(<Chain />)
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await user.click(screen.getByRole('button', { name: 'Acme' }))
  expect(screen.getByRole('dialog', { name: 'Form' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus()
})
