import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { FilterBar } from './FilterBar'

const OWNERS = [{ value: '', label: 'Anyone' }, { value: 'ana@example.com', label: 'Me' }]

function bar(more: Partial<Parameters<typeof FilterBar>[0]> = {}) {
  const props = {
    find: '', onFind: vi.fn(), noun: 'organisations', onAdd: vi.fn(),
    owner: { value: '', onChange: vi.fn(), options: OWNERS },
    ...more,
  }
  const { container } = render(<FilterBar {...props} />)
  return { props, container }
}

test('the right side is the filter box, Handled by and + Add new, in that order, after the page\'s own controls', () => {
  const { container } = bar({ left: <button type="button">List</button> })
  const [start, end] = Array.from(container.querySelector('.tn-custom-filterbar')!.children) as HTMLElement[]
  expect(within(start).getByRole('button', { name: 'List' })).toBeInTheDocument()
  const controls = Array.from(end.querySelectorAll('input, button')).map((el) => el.getAttribute('aria-label') ?? el.textContent)
  expect(controls).toEqual(['Filter organisations', 'Handled by', '+ Add new'])
})

test('the filter box names what it filters and passes on what is typed', async () => {
  const user = userEvent.setup()
  const { props } = bar({ noun: 'people' })
  const box = screen.getByRole('searchbox', { name: 'Filter people' })
  expect(box).toHaveAttribute('placeholder', 'Filter people…')
  await user.type(box, 'a')
  expect(props.onFind).toHaveBeenCalledWith('a')
})

test('Handled by offers the owners and passes on the choice', async () => {
  const user = userEvent.setup()
  const { props } = bar()
  await user.click(screen.getByRole('button', { name: 'Handled by' }))
  await user.click(screen.getByRole('menuitemradio', { name: 'Me' }))
  expect(props.owner.onChange).toHaveBeenCalledWith('ana@example.com')
})

test('+ Add new runs the page\'s add', async () => {
  const user = userEvent.setup()
  const { props } = bar()
  await user.click(screen.getByRole('button', { name: '+ Add new' }))
  expect(props.onAdd).toHaveBeenCalledOnce()
})

test('each part can be off: the filter box, Handled by, and + Add new with a reason', () => {
  bar({ findDisabled: true, owner: { value: '', onChange: vi.fn(), options: OWNERS, disabled: true }, addDisabled: true, addTitle: 'Not here yet' })
  expect(screen.getByRole('searchbox', { name: 'Filter organisations' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Handled by' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '+ Add new' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '+ Add new' })).toHaveAttribute('title', 'Not here yet')
})

test('with no controls of its own, the bar is the right side alone', () => {
  const { container } = bar()
  expect(container.querySelector('.tn-custom-filterbar-start')).toBeNull()
  expect(container.querySelector('.tn-custom-filterbar-end')).not.toBeNull()
})
