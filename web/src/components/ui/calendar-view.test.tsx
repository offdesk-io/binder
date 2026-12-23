import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { CalendarView } from '@/components/ui/calendar-view'

type Item = { id: string; title: string; date: string }
const START: Item[] = [
  { id: 'a', title: 'Call Acme', date: '2031-04-10' },
  { id: 'b', title: 'Lunch', date: '2031-04-10T12:30' },
  { id: 'c', title: 'Write', date: '2031-04-10T09:00' },
  { id: 'd', title: 'Send', date: '2031-04-10' },
]

function Harness({ onMove, maxPerDay }: { onMove?: (i: Item, day: string) => void | Promise<void>; maxPerDay?: number }) {
  const [items, setItems] = useState(START)
  return (
    <CalendarView
      items={items}
      months={['2031-04']}
      today="2031-04-15"
      maxPerDay={maxPerDay}
      getKey={(i) => i.id}
      getDate={(i) => i.date}
      onMoveItem={(i, day) => {
        const answer = onMove?.(i, day)
        if (answer) return answer
        setItems((list) => list.map((x) => (x.id === i.id ? { ...x, date: day + x.date.slice(10) } : x)))
      }}
      renderItem={(i, ctx) => <span>{ctx.time && `${ctx.time} `}{i.title}</span>}
    />
  )
}

const day = (d: string) => document.querySelector(`td[data-day="${d}"]`) as HTMLElement
const item = (title: string) => screen.getByText(title, { exact: false }).closest('li') as HTMLElement
const dt = () => ({ setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: '', dropEffect: '' })

test('a month as a table, Monday first, with the days either side marked and today current', () => {
  render(<Harness />)
  expect(screen.getByRole('heading', { level: 2, name: 'April 2031' })).toBeInTheDocument()
  const table = screen.getByRole('table', { name: 'April 2031' })
  expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  expect(day('2031-03-31')).toHaveAttribute('data-outside')
  expect(day('2031-04-01')).not.toHaveAttribute('data-outside')
  expect(day('2031-04-15')).toHaveAttribute('aria-current', 'date')
})

test('the weekday heads are left-aligned on the day numbers\' inset, with no fill', () => {
  render(<Harness />)
  const heads = screen.getAllByRole('columnheader')
  expect(heads).toHaveLength(7)
  for (const th of heads) {
    expect(th).toHaveClass('text-left', 'px-1.5', 'max-[600px]:px-0.5')
    expect(th.className).not.toMatch(/(^| )bg-/)
  }
  expect(day('2031-04-10')).toHaveClass('p-1.5', 'max-[600px]:p-0.5')
})

test('a day lists its untimed items first, then by the clock', () => {
  render(<Harness />)
  expect(within(day('2031-04-10')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Call Acme', 'Send', '09:00 Write', '12:30 Lunch'])
})

test('past maxPerDay a day folds behind See all, which opens and folds it again', async () => {
  const user = userEvent.setup()
  render(<Harness maxPerDay={2} />)
  expect(within(day('2031-04-10')).getAllByRole('listitem')).toHaveLength(2)
  await user.click(screen.getByRole('button', { name: 'See all (4)' }))
  expect(within(day('2031-04-10')).getAllByRole('listitem')).toHaveLength(4)
  expect(screen.getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true')
})

test('Space picks an item up, the arrows carry it a day or a week, and Space puts it down', async () => {
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<Harness onMove={onMove} />)
  item('Call Acme').focus()
  await user.keyboard(' ')
  expect(screen.getByRole('status')).toHaveTextContent('Picked up a, on Thursday 10 April 2031.')
  await user.keyboard('{ArrowDown}')
  expect(day('2031-04-17')).toHaveAttribute('data-drop')
  expect(within(day('2031-04-17')).getByText('Call Acme')).toBeInTheDocument()
  expect(item('Call Acme')).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('status')).toHaveTextContent('Friday 18 April 2031')
  await user.keyboard('{ArrowUp}{ArrowLeft}')
  expect(screen.getByRole('status')).toHaveTextContent('Thursday 10 April 2031, where it was.')
  await user.keyboard('{ArrowDown}{Escape}')
  expect(within(day('2031-04-10')).getByText('Call Acme')).toBeInTheDocument()
  await user.keyboard(' {ArrowRight} ')
  expect(onMove).toHaveBeenCalledWith(START[0], '2031-04-11')
  expect(screen.getByRole('status')).toHaveTextContent('a moved to Friday 11 April 2031.')
})

test('Up stops at the edge of the month shown', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  item('Call Acme').focus()
  await user.keyboard(' {ArrowUp}{ArrowUp}')
  expect(within(day('2031-04-03')).getByText('Call Acme')).toBeInTheDocument()
})

test('a drag lights the day it is over and a drop moves the item there', () => {
  const onMove = vi.fn()
  render(<Harness onMove={onMove} />)
  fireEvent.dragStart(item('Lunch'), { dataTransfer: dt() })
  fireEvent.dragOver(day('2031-04-12'), { dataTransfer: dt() })
  expect(day('2031-04-12')).toHaveAttribute('data-drop')
  fireEvent.dragOver(day('2031-04-10'), { dataTransfer: dt() })
  expect(day('2031-04-10')).not.toHaveAttribute('data-drop')
  fireEvent.dragOver(day('2031-04-12'), { dataTransfer: dt() })
  fireEvent.drop(day('2031-04-12'), { dataTransfer: dt() })
  expect(onMove).toHaveBeenCalledWith(START[1], '2031-04-12')
  expect(day('2031-04-12')).not.toHaveAttribute('data-drop')
})

test('a promise holds the item on its new day, faded, and a rejection puts it back', async () => {
  let fail!: () => void
  render(<Harness onMove={() => new Promise<void>((_, reject) => { fail = () => reject(new Error('no')) })} />)
  fireEvent.dragStart(item('Lunch'), { dataTransfer: dt() })
  fireEvent.dragOver(day('2031-04-12'), { dataTransfer: dt() })
  fireEvent.drop(day('2031-04-12'), { dataTransfer: dt() })
  expect(within(day('2031-04-12')).getByText('Lunch', { exact: false })).toBeInTheDocument()
  expect(item('Lunch')).toHaveAttribute('aria-busy', 'true')
  await act(async () => { fail() })
  expect(within(day('2031-04-10')).getByText('Lunch', { exact: false })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('b went back to Thursday 10 April 2031.')
})

test('with one month, a day outside it draws its items, takes a drop and passes one on by keyboard', async () => {
  const user = userEvent.setup()
  const onMove = vi.fn()
  render(<Harness onMove={onMove} />)
  // By pointer, onto the Monday of March that starts April's first week, and back.
  const data = dt()
  fireEvent.dragStart(item('Lunch'), { dataTransfer: data })
  fireEvent.dragOver(day('2031-03-31'), { dataTransfer: data })
  expect(day('2031-03-31')).toHaveAttribute('data-drop')
  fireEvent.drop(day('2031-03-31'), { dataTransfer: data })
  expect(onMove).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Lunch' }), '2031-03-31')
  expect(within(day('2031-03-31')).getByText(/Lunch/)).toBeInTheDocument()
  // By keyboard, from there across the month's edge and back over it.
  item('Lunch').focus()
  await user.keyboard(' {ArrowRight}{ArrowLeft} ')
  expect(onMove).toHaveBeenCalledTimes(1)
  item('Lunch').focus()
  await user.keyboard(' {ArrowRight} ')
  expect(onMove).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Lunch' }), '2031-04-01')
  item('Lunch').focus()
  await user.keyboard(' {ArrowLeft} ')
  expect(onMove).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Lunch' }), '2031-03-31')
})

test('with several months, a day outside its month stays bare, so nothing shows twice', () => {
  render(<CalendarView items={[{ id: 'a', title: 'Edge', date: '2031-04-01' }]} months={['2031-03', '2031-04']}
    getKey={(i) => i.id} getDate={(i) => i.date} onMoveItem={() => {}} renderItem={(i) => <span>{i.title}</span>} />)
  expect(screen.getAllByText('Edge')).toHaveLength(1)
  const [inMarch, inApril] = [...document.querySelectorAll('td[data-day="2031-04-01"]')]
  expect(inMarch).toHaveAttribute('data-outside')
  expect(inMarch.textContent).toBe('1')
  const data = dt()
  fireEvent.dragStart(within(inApril as HTMLElement).getByText('Edge').closest('li')!, { dataTransfer: data })
  fireEvent.dragOver(inMarch, { dataTransfer: data })
  expect(inMarch).not.toHaveAttribute('data-drop')
})
