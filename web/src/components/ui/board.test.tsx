import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { Board, ColumnAdd, type BoardMove } from '@/components/ui/board'

afterEach(() => { vi.restoreAllMocks() })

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

/* ---- ordered by hand ---- */

const HAND: Item[] = [
  ...['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, col: 'lead' })),
  ...['X', 'Y', 'Z'].map((name) => ({ id: name, name, col: 'contacted' })),
]

/** What an app that keeps an order does with a move. */
const put = (list: Item[], m: BoardMove<Item>) => {
  const rest = list.filter((i) => i.id !== m.key)
  const at = m.before === null ? rest.length : rest.findIndex((i) => i.id === m.before)
  return [...rest.slice(0, at), { ...m.item, col: m.to }, ...rest.slice(at)]
}

function ByHand({ order = 'hand', sorted, onMove, wait }: { order?: 'hand' | 'sorted'; sorted?: string; onMove?: (m: BoardMove<Item>) => void; wait?: (m: BoardMove<Item>) => Promise<boolean> }) {
  const [items, setItems] = useState(HAND)
  return (
    <Board
      aria-label="Board" foldable order={order} columns={COLUMNS.map((c) => ({ ...c, sorted: c.key === sorted }))} landsAt={sorted ? () => 0 : undefined} items={items} getKey={(i) => i.id} getColumn={(i) => i.col}
      onMove={(m) => {
        onMove?.(m)
        if (!wait) { setItems((list) => put(list, m)); return }
        return wait(m).then((ok) => { if (ok) setItems((list) => put(list, m)); return ok })
      }}
      renderCard={(i) => <a href={`/o/${i.id}`}>{i.name}</a>}
    />
  )
}

/** jsdom lays nothing out, so each card and ghost is 40px high with 10 between, in a body from 100 to 500. */
const TOP = 100
function layOut() {
  const box = (top: number, height: number) => ({ x: 0, y: top, left: 0, right: 300, width: 300, top, height, bottom: top + height, toJSON() {} })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('[data-slot=board-column-body]')) return box(TOP, 400)
    if (!this.matches('[data-slot=board-item], [data-slot=drop-ghost]')) return box(0, 700)
    // The dragged card is hidden behind a ghost in its own place.
    const drawn = [...this.parentElement!.children].filter((el) => !el.previousElementSibling?.hasAttribute('data-own'))
    return box(TOP + drawn.indexOf(this) * 50, 40)
  })
}
const names = (col: string) => [...body(col).children].filter((el) => !el.previousElementSibling?.hasAttribute('data-own'))
  .map((el) => (el.getAttribute('data-slot') === 'drop-ghost' ? '*' : el.textContent)).join('')
const send = (what: 'dragOver' | 'drop', on: Element, y: number) => {
  const e = createEvent[what](on, { dataTransfer: dt() })
  Object.defineProperty(e, 'clientY', { value: y })
  fireEvent(on, e)
}
/** On the lower half of a card, so under it. */
const under = (col: string, n: number) => [body(col).children[n]!, TOP + n * 50 + 35] as const

test('by hand, a card lands where the ghost was, in another column and in its own', () => {
  layOut()
  for (const [name, col, y, ghost, landed, index, before] of [
    ['A', 'Contacted', 105, '*XYZ', 'AXYZ', 0, 'X'],
    ['A', 'Contacted', 135, 'X*YZ', 'XAYZ', 1, 'Y'],
    ['A', 'Contacted', 185, 'XY*Z', 'XYAZ', 2, 'Z'],
    ['A', 'Contacted', 450, 'XYZ*', 'XYZA', 3, null],
    ['A', 'Lead', 185, 'AB*CD', 'BACD', 1, 'C'],
    ['A', 'Lead', 450, 'ABCD*', 'BCDA', 3, null],
    ['D', 'Lead', 105, '*ABCD', 'DABC', 0, 'A'],
    ['C', 'Lead', 135, 'A*BCD', 'ACBD', 1, 'B'],
  ] as const) {
    for (const flick of [false, true]) {
      const onMove = vi.fn()
      const page = render(<ByHand onMove={onMove} />)
      fireEvent.dragStart(card(name), { dataTransfer: dt() })
      if (!flick) {
        send('dragOver', body(col), y)
        expect(names(col), `${name} at ${y}`).toBe(ghost)
      }
      send('drop', body(col), y)
      expect(names(col), `${name} at ${y}`).toBe(landed)
      expect(onMove).toHaveBeenCalledTimes(1)
      expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ key: name, to: col.toLowerCase(), index, before, via: 'drag' }))
      expect(document.querySelector('[data-slot=drop-ghost], [data-dragging]')).toBeNull()
      page.unmount()
    }
  }
})

test('by hand, a drop just after the ghost came lands with it, on a card, in a gap and on the ghost', () => {
  layOut()
  for (const [name, col, landed] of [['A', 'Contacted', 'XAYZ'], ['C', 'Lead', 'ACBD']] as const) {
    // The ghost is under the first card, from 150 to 190. The next card has moved down to 200.
    for (const [on, y] of [[1, 170], [1, 195], [2, 205], [0, 135]] as const) {
      const page = render(<ByHand />)
      fireEvent.dragStart(card(name), { dataTransfer: dt() })
      send('dragOver', ...under(col, 0))
      expect(body(col).children[1]).toHaveAttribute('data-slot', 'drop-ghost')
      // The ghost takes no pointer events, so a drop on it or in the gap is the column's own.
      send('drop', on === 1 ? body(col) : body(col).children[on]!, y)
      expect(names(col), `${name} at ${y}`).toBe(landed)
      page.unmount()
    }
  }
})

test('by hand, a drop in its own place moves nothing, and a folded column takes the card last', async () => {
  layOut()
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<ByHand onMove={onMove} />)
  for (const y of [135, 160, 185]) {
    fireEvent.dragStart(card('B'), { dataTransfer: dt() })
    send('dragOver', body('Lead'), y)
    expect(names('Lead')).toBe('A*CD')
    send('drop', body('Lead'), y)
  }
  expect(onMove).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Collapse column Contacted' }))
  fireEvent.dragStart(card('B'), { dataTransfer: dt() })
  send('drop', body('Contacted'), 110)
  expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ key: 'B', to: 'contacted', index: 3, before: null, after: 'Z' }))
})

test('by hand, cards dropped one after another keep their places while the app answers, and after', async () => {
  layOut()
  const answers: ((ok: boolean) => void)[] = []
  render(<ByHand wait={() => new Promise((r) => { answers.push(r) })} />)
  const move = (name: string, col: string, y: number) => { fireEvent.dragStart(card(name), { dataTransfer: dt() }); send('drop', body(col), y) }
  move('D', 'Contacted', 105)
  expect(names('Contacted')).toBe('DXYZ')
  move('A', 'Contacted', 105)
  move('X', 'Lead', 105)
  move('C', 'Lead', 105)
  expect([names('Lead'), names('Contacted')]).toEqual(['CXB', 'ADYZ'])
  await act(async () => { answers[2]!(true) })
  expect([names('Lead'), names('Contacted')]).toEqual(['CXB', 'ADYZ'])
  await act(async () => { answers[0]!(true) })
  await act(async () => { answers[1]!(true) })
  expect([names('Lead'), names('Contacted')]).toEqual(['CXB', 'ADYZ'])
  // The last is refused, and only that one goes back.
  await act(async () => { answers[3]!(false) })
  expect([names('Lead'), names('Contacted')]).toEqual(['XBC', 'ADYZ'])
})

test('by hand, Up and Down move a held card along its column', async () => {
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<ByHand onMove={onMove} />)
  card('B').focus()
  await user.keyboard(' {ArrowDown}')
  expect(names('Lead')).toBe('ACBD')
  expect(card('B')).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Lead, 3 of 4')
  await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
  expect(screen.getByRole('status')).toHaveTextContent('Lead, 4 of 4')
  // It crosses at its height, as far as the next column goes, and goes up from there.
  await user.keyboard('{ArrowUp}{ArrowRight}{ArrowUp}')
  expect(names('Contacted')).toBe('XBYZ')
  await user.keyboard(' ')
  expect(onMove).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'B', from: 'lead', to: 'contacted', index: 1, before: 'Y', after: 'X', via: 'keyboard' }))
  expect(screen.getByRole('status')).toHaveTextContent('B moved to Contacted, 2 of 4.')
  expect(card('B')).toHaveFocus()
  // Within one column.
  await user.keyboard(' {ArrowUp} ')
  expect(names('Contacted')).toBe('BXYZ')
  expect(onMove).toHaveBeenLastCalledWith(expect.objectContaining({ from: 'contacted', to: 'contacted', index: 0, before: 'X', after: null }))
  // Back where it was, it has not moved.
  await user.keyboard(' {ArrowDown}{ArrowUp} ')
  expect(onMove).toHaveBeenCalledTimes(2)
  await user.keyboard(' {ArrowDown}{Escape}')
  expect(names('Contacted')).toBe('BXYZ')
})

test('sorted, a drop at any height goes where the sort says, and the card\'s own column keeps its order', async () => {
  layOut()
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<ByHand order="sorted" onMove={onMove} />)
  fireEvent.dragStart(card('C'), { dataTransfer: dt() })
  send('dragOver', body('Lead'), 105)
  expect(names('Lead')).toBe('AB*D')
  send('drop', body('Lead'), 105)
  expect(onMove).not.toHaveBeenCalled()
  fireEvent.dragStart(card('C'), { dataTransfer: dt() })
  send('dragOver', body('Contacted'), 105)
  expect(names('Contacted')).toBe('XYZ*')
  fireEvent.dragEnd(card('C'))
  // Carried over and back from the keyboard, it is shown in its own place.
  card('C').focus()
  await user.keyboard(' {ArrowRight}{ArrowLeft}{ArrowUp}')
  expect(names('Lead')).toBe('ABCD')
})

test('a sorted column of a board ordered by hand puts a card where the sort says, and keeps its own in order', async () => {
  layOut()
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<ByHand sorted="contacted" onMove={onMove} />)
  fireEvent.dragStart(card('Z'), { dataTransfer: dt() })
  send('dragOver', body('Contacted'), 105)
  expect(names('Contacted')).toBe('XY*')
  send('drop', body('Contacted'), 105)
  card('Z').focus()
  await user.keyboard(' {ArrowUp} ')
  expect(names('Contacted')).toBe('XYZ')
  expect(onMove).not.toHaveBeenCalled()
  fireEvent.dragStart(card('A'), { dataTransfer: dt() })
  send('dragOver', body('Contacted'), 185)
  expect(names('Contacted')).toBe('*XYZ')
  send('drop', body('Contacted'), 185)
  expect(names('Contacted')).toBe('AXYZ')
  // The rest of the board is still by hand.
  fireEvent.dragStart(card('B'), { dataTransfer: dt() })
  send('drop', body('Lead'), 450)
  expect(names('Lead')).toBe('CDB')
})
