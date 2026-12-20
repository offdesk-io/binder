import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { SegmentedControl } from '@/components/ui/segmented-control'

const OPTIONS = [
  { value: 'list', label: 'List' },
  { value: 'board', label: 'Board' },
  { value: 'cal', label: 'Calendar', disabled: true },
  { value: 'map', label: 'Map' },
]

function Kept({ onChange = () => {}, inForm = false }: { onChange?: (v: string) => void; inForm?: boolean }) {
  const [v, setV] = useState('board')
  const control = <SegmentedControl aria-label="View" value={v} onChange={(x) => { setV(x); onChange(x) }} options={OPTIONS} />
  return <><button>Before</button>{inForm ? <form>{control}</form> : control}</>
}

test('a radiogroup of radios, the chosen one checked', () => {
  render(<Kept />)
  expect(screen.getByRole('radiogroup', { name: 'View' })).toBeInTheDocument()
  expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['List', 'Board', 'Calendar', 'Map'])
  expect(screen.getByRole('radio', { name: 'Board' })).toHaveAttribute('aria-checked', 'true')
})

test('Tab lands on the chosen segment, and the arrows move and choose, skipping a disabled one and going round', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Kept onChange={onChange} />)
  await user.tab()
  await user.tab()
  expect(screen.getByRole('radio', { name: 'Board' })).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('radio', { name: 'Map' })).toHaveFocus()
  expect(screen.getByRole('radio', { name: 'Map' })).toBeChecked()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('radio', { name: 'List' })).toBeChecked()
  await user.keyboard('{ArrowLeft}')
  expect(screen.getByRole('radio', { name: 'Map' })).toBeChecked()
  await user.keyboard('{ArrowUp}')
  expect(screen.getByRole('radio', { name: 'Board' })).toBeChecked()
  expect(onChange.mock.calls.map((c) => c[0])).toEqual(['map', 'list', 'map', 'board'])
})

test('a click chooses; clicking the chosen one again changes nothing', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Kept onChange={onChange} />)
  await user.click(screen.getByRole('radio', { name: 'List' }))
  await user.click(screen.getByRole('radio', { name: 'List' }))
  expect(onChange.mock.calls).toEqual([['list']])
})

test('inside a form the extra inputs stay hidden and a click does not submit', async () => {
  const user = userEvent.setup()
  const submit = vi.fn((e: Event) => e.preventDefault())
  render(<Kept inForm />)
  document.querySelector('form')!.addEventListener('submit', submit)
  expect(screen.getAllByRole('radio')).toHaveLength(4)
  await user.click(screen.getByRole('radio', { name: 'List' }))
  expect(screen.getByRole('radio', { name: 'List' })).toBeChecked()
  expect(submit).not.toHaveBeenCalled()
})
