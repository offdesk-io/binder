import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Dropdown } from '@/components/ui/dropdown'

const OPTIONS = [
  { value: '', label: 'Anyone' },
  { value: 'a', label: 'Ana', group: 'People' },
  { value: 'r', label: 'Rui', group: 'People' },
]

function setup(onChange = vi.fn()) {
  render(<><button>Before</button><Dropdown aria-label="Handled by" value="" onChange={onChange} options={OPTIONS} /></>)
  return { user: userEvent.setup(), onChange, button: screen.getByRole('button', { name: 'Handled by' }) }
}

test('the button shows the current choice and names the field', () => {
  const { button } = setup()
  expect(button).toHaveTextContent('Anyone')
  expect(button).toHaveAttribute('aria-haspopup', 'menu')
  expect(button).toHaveAttribute('aria-expanded', 'false')
})

test('Enter opens the menu on the first item, the arrows go round, Escape puts focus back on the button', async () => {
  const { user, button } = setup()
  await user.tab()
  await user.tab()
  expect(button).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('menu', { name: 'Handled by' })).toBeInTheDocument()
  expect(screen.getByRole('menuitemradio', { name: 'Anyone' })).toHaveFocus()
  expect(screen.getByRole('menuitemradio', { name: 'Anyone' })).toHaveAttribute('aria-checked', 'true')
  await user.keyboard('{ArrowUp}')
  expect(screen.getByRole('menuitemradio', { name: 'Rui' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('menuitemradio', { name: 'Anyone' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(button).toHaveFocus()
})

test('Tab shuts the menu and leaves focus on the button', async () => {
  const { user, button } = setup()
  button.focus()
  await user.keyboard('{Enter}')
  await user.tab()
  expect(screen.queryByRole('menu')).toBeNull()
  expect(button).toHaveFocus()
})

test('Up opens it as well as Down', async () => {
  const { user, button } = setup()
  button.focus()
  await user.keyboard('{ArrowUp}')
  expect(screen.getByRole('menu')).toBeInTheDocument()
  await user.keyboard('{Escape}')
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('menu')).toBeInTheDocument()
})

test('a pick calls onChange once, closes the menu and puts focus back on the button; the current one calls nothing', async () => {
  const { user, onChange, button } = setup()
  await user.click(button)
  expect(screen.getByText('People')).toBeInTheDocument()
  await user.click(screen.getByRole('menuitemradio', { name: 'Ana' }))
  expect(onChange).toHaveBeenCalledWith('a')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(button).toHaveFocus()
  await user.click(button)
  await user.click(screen.getByRole('menuitemradio', { name: 'Anyone' }))
  expect(onChange).toHaveBeenCalledTimes(1)
})

test('a click outside closes it and still reaches what was clicked', async () => {
  const { user, button } = setup()
  const outside = vi.fn()
  screen.getByRole('button', { name: 'Before' }).addEventListener('click', outside)
  await user.click(button)
  await user.click(screen.getByRole('button', { name: 'Before' }))
  expect(screen.queryByRole('menu')).toBeNull()
  expect(outside).toHaveBeenCalled()
})

test('a disabled dropdown does not open', async () => {
  const user = userEvent.setup()
  render(<Dropdown aria-label="Year" value="" onChange={() => {}} options={OPTIONS} disabled />)
  await user.click(screen.getByRole('button', { name: 'Year' }))
  expect(screen.queryByRole('menu')).toBeNull()
})
