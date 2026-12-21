import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { act } from 'react'
import { renderApp } from '../test/render'
import { DROP_ASK_MS, StepEntry } from './StepEntry'

const base = { type: 'call', people: [] as string[], meta: 'Rui', text: 'Intro call' }

test('a past step shows its day, time, people and who logged it on one line, the text under it, and no tick', () => {
  renderApp(<StepEntry {...base} kind="past" at="2026-11-10T09:30:00" time="09:30" people={['Bo', 'Cy']} />)
  const article = screen.getByRole('article')
  expect(article).toHaveTextContent(/Call.*10 Nov 2026.*09:30.*Bo, Cy · Rui/)
  expect(screen.getByText('Intro call')).toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

test('a next step has a tick, a due date and the Next label; the tick and Edit are their own clicks, the organisation opens it', async () => {
  const user = userEvent.setup()
  const [done, edit, click] = [vi.fn(), vi.fn(), vi.fn()]
  renderApp(<StepEntry {...base} kind="next" at="2026-12-05" meta="Next" onDone={done} doneLabel="Mark done: x" onEdit={edit} editLabel="Edit x" org={{ name: 'Acme', slug: 'acme' }} onClick={click} />)
  expect(screen.getByRole('article')).toHaveTextContent(/Call.*5 Dec 2026.*Next/)
  await user.click(screen.getByRole('checkbox', { name: 'Mark done: x' }))
  await user.click(screen.getByRole('button', { name: 'Edit x' }))
  expect(done).toHaveBeenCalledTimes(1)
  expect(edit).toHaveBeenCalledTimes(1)
  expect(click).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Acme' }))
  expect(click).toHaveBeenCalledTimes(1)
})

test('an old step keeps its Next line, and an organisation can be named and linked', () => {
  renderApp(<StepEntry {...base} kind="past" at="2026-11-10T09:30:00" next={{ text: 'Send rates', due: '2026-11-20' }} org={{ name: 'Acme', slug: 'acme' }} />)
  expect(screen.getByText(/Next: Send rates/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Acme' })).toHaveAttribute('href', '/o/acme')
})

test('a card on a calendar day leaves the date out, and flags overdue', () => {
  renderApp(<StepEntry kind="next" type="call" at="2026-12-05" hideDate overdue time="14:30" text="Send it" org={{ name: 'Acme', slug: 'acme' }} onClick={() => {}} />)
  expect(screen.getByRole('article').textContent).toBe('OverdueCall14:30AcmeSend it')
})

test('the compact card is one line, with the full text as its tooltip, and keeps the tick', async () => {
  const done = vi.fn()
  renderApp(<StepEntry compact kind="next" type="call" hideDate time="14:30" text="Send the long proposal" org={{ name: 'Acme', slug: 'acme' }}
    onClick={() => {}} onDone={done} doneLabel="Mark done: Acme" />)
  const card = screen.getByRole('article')
  expect(card).toHaveAttribute('title', 'Acme: Send the long proposal')
  expect(card.textContent).toBe('14:30CallAcmeSend the long proposal')
  await userEvent.setup().click(screen.getByRole('checkbox', { name: 'Mark done: Acme' }))
  expect(done).toHaveBeenCalledTimes(1)
})

test('Drop asks again once its confirmation has waited too long', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const drop = vi.fn()
    renderApp(<StepEntry {...base} kind="next" at="2026-12-05" onDrop={drop} dropLabel="x" />)
    await user.click(screen.getByRole('button', { name: 'Drop step: x' }))
    expect(screen.getByRole('button', { name: 'Confirm drop: x' })).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(DROP_ASK_MS) })
    await user.click(screen.getByRole('button', { name: 'Drop step: x' }))
    expect(drop).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Confirm drop: x' }))
    expect(drop).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
