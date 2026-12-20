import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { StepSlider } from '@/components/ui/step-slider'

const STEPS = [
  { value: 'low', label: 'Low' },
  { value: 'med', label: 'Med' },
  { value: 'high', label: 'High' },
]

function Kept({ onChange, disabled }: { onChange: (v: string) => void; disabled?: boolean }) {
  const [v, setV] = useState('med')
  return <StepSlider aria-label="Impact" steps={STEPS} value={v} disabled={disabled} onChange={(x) => { setV(x); onChange(x) }} />
}

test('the thumb is the slider, named and read out by the stop', () => {
  render(<Kept onChange={() => {}} />)
  const s = screen.getByRole('slider', { name: 'Impact' })
  expect(s).toHaveAttribute('aria-valuemin', '0')
  expect(s).toHaveAttribute('aria-valuemax', '2')
  expect(s).toHaveAttribute('aria-valuenow', '1')
  expect(s).toHaveAttribute('aria-valuetext', 'Med')
})

test('the arrows, Home and End each settle on a stop and call onChange once', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Kept onChange={onChange} />)
  await user.tab()
  expect(screen.getByRole('slider')).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  await user.keyboard('{ArrowRight}')
  await user.keyboard('{Home}')
  await user.keyboard('{ArrowUp}')
  await user.keyboard('{End}')
  await user.keyboard('{ArrowDown}')
  await user.keyboard('{ArrowLeft}')
  expect(onChange.mock.calls.map((c) => c[0])).toEqual(['high', 'low', 'med', 'high', 'med', 'low'])
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', 'Low')
})

test("a stop's name is clicked to move there", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Kept onChange={onChange} />)
  await user.click(screen.getByText('High'))
  expect(onChange).toHaveBeenCalledWith('high')
})

test('a disabled slider is out of the tab order and says so', () => {
  render(<Kept onChange={() => {}} disabled />)
  const s = screen.getByRole('slider')
  expect(s).not.toHaveAttribute('tabindex')
  expect(s).toHaveAttribute('aria-disabled', 'true')
})

test('selectOnNarrow adds a native select with the same name and value', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<StepSlider aria-label="Stage" steps={STEPS} value="low" onChange={onChange} selectOnNarrow />)
  const select = screen.getByRole('combobox', { name: 'Stage' })
  expect(select).toHaveValue('0')
  await user.selectOptions(select, 'High')
  expect(onChange).toHaveBeenCalledWith('high')
})
