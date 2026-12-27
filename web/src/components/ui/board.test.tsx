import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Board, ColumnAdd, type BoardMove } from '@/components/ui/board'

type Item = { id: string; name: string; col: string }
const START: Item[] = [
  { id: '1', name: 'Acme', col: 'lead' },
  { id: '2', name: 'Bolt', col: 'lead' },
  { id: '3', name: 'Cobalt', col: 'contacted' },
]
const COLUMNS = [
  { key: 'lead', label: 'Lead', footer: <ColumnAdd aria-label="Add to Lead">Add lead</ColumnAdd> },
  { key: 'contacted', label: 'Contacted' },
  { key: 'won', label: 'Won', empty: 'No clients won yet', muted: true },
]

function Harness({ onMove, onOpen, foldable }: { onMove?: (m: BoardMove<Item>) => boolean | void | Promise<boolean | void>; onOpen?: (i: Item) => void; foldable?: boolean }) {
  const [items, setItems] = useState(START)
  return (
    <Board
      aria-label="Board"
      foldable={foldable}
      foldKey={foldable ? 'test.fold' : undefined}
      columns={COLUMNS}
      items={items}
      getKey={(i) => i.id}
      getColumn={(i) => i.col}
      canDrop={(_i, to, from) => from === to || from !== 'won'}
      onOpen={onOpen}
      onMove={(m) => {
        const answer = onMove?.(m)
        if (answer === false) return false
        if (answer instanceof Promise) return answer
        setItems((list) => list.map((i) => (i.id === m.key ? { ...i, col: m.to } : i)))
      }}
      renderCard={(i) => <a href={`/o/${i.id}`}>{i.name}</a>}
    />
  )
}

const column = (name: string) => screen.getByRole('heading', { name, level: 2 }).closest('[data-slot=board-column]') as HTMLElement
const body = (name: string) => column(name).querySelector('[data-slot=board-column-body]') as HTMLElement
const card = (name: string) => screen.getByRole('link', { name }).closest('[data-slot=board-item]') as HTMLElement
const dt = () => ({ setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: '', dropEffect: '' })

test('one column per key with its title, count, cards, footer and empty line', () => {
  render(<Harness />)
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Lead', 'Contacted', 'Won'])
  expect(within(column('Lead')).getByText('2')).toBeInTheDocument()
  expect(within(column('Lead')).getAllByRole('listitem')).toHaveLength(2)
  expect(within(column('Lead')).getByRole('button', { name: 'Add to Lead' })).toBeInTheDocument()
  expect(within(column('Won')).getByText('No clients won yet')).toBeInTheDocument()
  expect(within(column('Won')).queryByRole('list')).toBeNull()
})

test('the link inside a card leaves the tab order, and Enter on the card opens it', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  render(<Harness onOpen={onOpen} />)
  expect(screen.getByRole('link', { name: 'Acme' })).toHaveAttribute('tabindex', '-1')
  await user.tab()
  expect(card('Acme')).toHaveFocus()
  await user.tab()
  expect(card('Bolt')).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(onOpen).toHaveBeenCalledWith(START[1])
})

test('Space picks a card up, the arrows carry it, Space puts it down last in the column, and focus follows', async () => {
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<Harness onMove={onMove} />)
  card('Acme').focus()
  await user.keyboard(' ')
  expect(card('Acme')).toHaveAttribute('data-held')
  expect(screen.getByRole('status')).toHaveTextContent('Picked up 1. Lead, 1 of 2.')
  await user.keyboard('{ArrowRight}')
  expect(within(column('Contacted')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(column('Contacted')).toHaveAttribute('data-drop', 'accept')
  expect(card('Acme')).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Contacted, 2 of 2')
  await user.keyboard('{ArrowUp}')
  expect(screen.getByRole('status')).toHaveTextContent('Contacted, 2 of 2')
  await user.keyboard(' ')
  expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ key: '1', from: 'lead', to: 'contacted', before: null, index: 1, via: 'keyboard' }))
  // Once the app's items show the move, its order is the one drawn.
  expect(within(column('Contacted')).getAllByRole('link').map((a) => a.textContent)).toEqual(['Acme', 'Cobalt'])
  expect(card('Acme')).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('1 moved to Contacted.')
})

test('Escape puts a held card back, and putting it down in its own column moves nothing', async () => {
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<Harness onMove={onMove} />)
  card('Acme').focus()
  await user.keyboard(' {ArrowRight}{ArrowRight}{Escape}')
  expect(within(column('Lead')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(card('Acme')).toHaveFocus()
  await user.keyboard(' {ArrowRight}{ArrowLeft} ')
  expect(onMove).not.toHaveBeenCalled()
  expect(screen.getByRole('status')).toHaveTextContent('1 stayed in Lead.')
})

test('a column that refuses the card says so and keeps it held', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  card('Acme').focus()
  await user.keyboard(' {ArrowRight}{ArrowRight}')
  expect(column('Won')).toHaveAttribute('data-drop', 'accept')
  // Won takes every card; a card in Won is the one refused elsewhere.
  await user.keyboard(' ')
  card('Acme').focus()
  await user.keyboard(' {ArrowLeft}')
  expect(column('Contacted')).toHaveAttribute('data-drop', 'deny')
  expect(screen.getByRole('status')).toHaveTextContent('Contacted does not take 1.')
  await user.keyboard(' ')
  expect(card('Acme')).toHaveAttribute('data-held')
})

test('tabbing away from a held card puts it back', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  card('Acme').focus()
  await user.keyboard(' {ArrowRight}')
  await user.tab({ shift: true })
  expect(card('Cobalt')).toHaveFocus()
  expect(within(column('Lead')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('1 put back in Lead.')
})

test('a drag over another column lights it and a drop moves the card there', () => {
  const onMove = vi.fn()
  render(<Harness onMove={onMove} />)
  fireEvent.dragStart(card('Acme'), { dataTransfer: dt() })
  fireEvent.dragOver(body('Contacted'), { dataTransfer: dt() })
  expect(column('Contacted')).toHaveAttribute('data-drop', 'accept')
  fireEvent.drop(body('Contacted'), { dataTransfer: dt() })
  expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ key: '1', to: 'contacted', via: 'drag' }))
  expect(column('Contacted')).not.toHaveAttribute('data-drop')
  expect(within(column('Contacted')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
})

test('the whole column takes a drop: its head, its foot, and one with no dragover before it', () => {
  for (const on of ['[data-slot=board-column-head]', '[data-slot=column-add]']) {
    const onMove = vi.fn()
    const page = render(<Harness onMove={onMove} />)
    fireEvent.dragStart(card('Cobalt'), { dataTransfer: dt() })
    fireEvent.drop(column('Lead').querySelector(on)!, { dataTransfer: dt() })
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ key: '3', from: 'contacted', to: 'lead', index: 2, via: 'drag' }))
    page.unmount()
  }
})

test('the ghost takes the place of an empty column\'s words', () => {
  render(<Harness />)
  fireEvent.dragStart(card('Acme'), { dataTransfer: dt() })
  fireEvent.dragOver(column('Won'), { dataTransfer: dt() })
  expect(body('Won').querySelector('[data-slot=drop-ghost]')).toBeInTheDocument()
  expect(within(column('Won')).queryByText('No clients won yet')).toBeNull()
  fireEvent.dragEnd(card('Acme'))
  expect(within(column('Won')).getByText('No clients won yet')).toBeInTheDocument()
})

test('a drop on its own column, or on one that refuses it, does nothing', () => {
  const onMove = vi.fn()
  render(<Harness onMove={onMove} />)
  fireEvent.dragStart(card('Acme'), { dataTransfer: dt() })
  fireEvent.dragOver(body('Lead'), { dataTransfer: dt() })
  expect(column('Lead')).not.toHaveAttribute('data-drop')
  fireEvent.drop(body('Lead'), { dataTransfer: dt() })
  expect(onMove).not.toHaveBeenCalled()
})

test('a promise holds the card where it was dropped, faded, and a no puts it back', async () => {
  let answer!: (ok: boolean) => void
  render(<Harness onMove={() => new Promise<boolean>((r) => { answer = r })} />)
  fireEvent.dragStart(card('Acme'), { dataTransfer: dt() })
  fireEvent.dragOver(body('Contacted'), { dataTransfer: dt() })
  fireEvent.drop(body('Contacted'), { dataTransfer: dt() })
  expect(within(column('Contacted')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(card('Acme')).toHaveAttribute('aria-busy', 'true')
  expect(card('Acme')).not.toHaveAttribute('draggable')
  await act(async () => { answer(false) })
  expect(within(column('Lead')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('1 went back to Lead.')
})

test('a foldable column folds to a rail that keeps its name and count, takes a drop, and is remembered', async () => {
  const user = userEvent.setup()
  localStorage.clear()
  const onMove = vi.fn()
  const first = render(<Harness foldable onMove={onMove} />)
  await user.click(screen.getByRole('button', { name: 'Collapse column Contacted' }))
  expect(column('Contacted')).toHaveAttribute('data-folded')
  expect(within(column('Contacted')).queryByRole('link', { name: 'Cobalt' })).toBeNull()
  expect(within(column('Contacted')).getByText('1')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Expand column Contacted' })).toHaveFocus()
  fireEvent.dragStart(card('Acme'), { dataTransfer: dt() })
  fireEvent.dragOver(body('Contacted'), { dataTransfer: dt() })
  expect(column('Contacted')).toHaveAttribute('data-drop', 'accept')
  fireEvent.drop(body('Contacted'), { dataTransfer: dt() })
  expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ key: '1', to: 'contacted', via: 'drag' }))
  first.unmount()
  render(<Harness foldable />)
  expect(column('Contacted')).toHaveAttribute('data-folded')
  await user.click(screen.getByRole('button', { name: 'Expand column Contacted' }))
  expect(within(column('Contacted')).getByRole('link', { name: 'Cobalt' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Collapse column Contacted' })).toHaveFocus()
  expect(localStorage.getItem('test.fold.contacted')).toBeNull()
})

test('a card carried from the keyboard opens a folded column while it is over it', async () => {
  const user = userEvent.setup()
  localStorage.clear()
  render(<Harness foldable />)
  await user.click(screen.getByRole('button', { name: 'Collapse column Contacted' }))
  card('Acme').focus()
  await user.keyboard(' {ArrowRight}')
  expect(column('Contacted')).not.toHaveAttribute('data-folded')
  expect(card('Acme')).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(column('Contacted')).toHaveAttribute('data-folded')
  localStorage.clear()
})

test('without foldable, columns have no fold button', () => {
  render(<Harness />)
  expect(screen.queryByRole('button', { name: /Collapse column/ })).toBeNull()
})
