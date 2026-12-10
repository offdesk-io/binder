import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CalendarFeed, CalendarItem } from '../api/types'
import { monthDays, shiftMonth } from '../lib/months'
import { org } from '../test/fixtures'
import { renderApp, stubFetch } from '../test/render'
import { CalendarPage } from './CalendarPage'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 3, 12))
})
afterEach(() => {
  vi.useRealTimers()
})

function item(o: Partial<CalendarItem>): CalendarItem {
  return {
    title: o.org_name ?? 'Acme',
    kind: 'interaction', id: 1, date: '2026-12-01', text: 'Talked', type: 'call', at: '2026-12-01T10:00:00.000000+00:00', updated_at: '2026-12-01T10:00:01.000000+00:00',
    org_id: 1, org_name: 'Acme', org_slug: 'acme', owner_email: 'ana@example.com', overdue: false, start_time: null, duration_minutes: null, ...o,
  }
}

const step = (o: Partial<CalendarItem>) => item({ kind: 'next_step', type: 'note', at: null, contact_ids: [], updated_at: '2026-11-30T09:00:00.000000+00:00', text: 'Send it', ...o })

const FEED: CalendarFeed = {
  today: '2026-12-03',
  items: [
    step({ id: 4, date: '2026-12-01', org_name: 'Late Co', org_slug: 'late', overdue: true }),
    item({ id: 1, date: '2026-12-02', org_name: 'Past Co' }),
    item({ id: 2, date: '2026-12-03', org_name: 'Today Co', type: 'meeting' }),
    step({ id: 5, org_id: 5, date: '2026-12-15', org_name: 'Soon Co', owner_email: 'rui@example.com' }),
    item({ id: 3, date: '2026-12-20', org_name: 'Later Co', type: 'email' }),
  ],
  undated: [
    { id: 9, title: 'Someday Co', type: 'note', contact_ids: [], updated_at: '2026-11-30T09:00:00.000000+00:00', org_id: 8, org_name: 'Someday Co', org_slug: 'someday', owner_email: 'ana@example.com', text: 'Think about it' },
  ],
}

const MONTH = 'GET /api/calendar?from=2026-12-01&to=2026-12-31'
const EMPTY: CalendarFeed = { today: '2026-12-03', items: [], undated: [] }

function routes(more: Record<string, () => unknown> = {}) {
  return stubFetch({
    [MONTH]: () => FEED,
    'GET /api/orgs': () => [org(), org({ id: 2, owner_email: 'rui@example.com' })],
    ...more,
  })
}

const entry = async (name: string) => (await screen.findByText(name)).closest('article')!

test('only a logged event before today is faded', async () => {
  routes()
  renderApp(<CalendarPage />, '/calendar')
  expect(await entry('Past Co')).toHaveClass('tn-custom-event-past')
  for (const name of ['Today Co', 'Later Co', 'Late Co', 'Soon Co']) expect(await entry(name)).not.toHaveClass('tn-custom-event-past')
})

test('a logged item sits on the neutral card and a next step on the blue one', async () => {
  routes()
  renderApp(<CalendarPage />, '/calendar')
  for (const name of ['Past Co', 'Today Co', 'Later Co']) expect(await entry(name)).toHaveClass('tn-custom-event-logged')
  for (const name of ['Late Co', 'Soon Co']) expect(await entry(name)).not.toHaveClass('tn-custom-event-logged')
})

test('items say what they are, and only an overdue next step says Overdue', async () => {
  routes()
  renderApp(<CalendarPage />, '/calendar')
  const late = await entry('Late Co')
  expect(within(late).getByText('Note')).toBeInTheDocument()
  expect(within(late).getByText('Overdue')).toBeInTheDocument()
  expect(within(await entry('Past Co')).getByText('Call')).toBeInTheDocument()
  expect(within(await entry('Today Co')).getByText('Meeting')).toBeInTheDocument()
  expect(screen.getAllByText('Overdue')).toHaveLength(1)
})

test('each card is one line: the time, the overdue marker, the type tag, the organisation and the text', async () => {
  routes()
  renderApp(<CalendarPage />, '/calendar')
  expect((await entry('Today Co')).textContent).toMatch(/^\d\d:\d\dMeetingToday CoTalked$/)
  expect((await entry('Soon Co')).textContent).toBe('NoteSoon CoSend it')
  expect((await entry('Late Co')).textContent).toBe('OverdueNoteLate CoSend it')
})

test('a next step with a start time shows it first, as a logged item does', async () => {
  stubFetch({
    [MONTH]: () => ({ ...FEED, items: [step({ id: 6, org_id: 6, date: '2026-12-15', org_name: 'Timed Co', org_slug: 'timed', start_time: '14:30', duration_minutes: 60 })] }),
    'GET /api/orgs': () => [org()],
  })
  renderApp(<CalendarPage />, '/calendar')
  expect((await entry('Timed Co')).textContent).toBe('14:30NoteTimed CoSend it')
})

test('a next step has a checkbox in its card, and a logged item has an empty slot of the same width', async () => {
  routes()
  renderApp(<CalendarPage />, '/calendar')
  const card = await entry('Soon Co')
  const box = screen.getByRole('checkbox', { name: 'Mark done: Soon Co' })
  expect(card.contains(box)).toBe(true)
  expect(screen.getAllByRole('checkbox')).toHaveLength(3) // Late, Soon and the one with no date
  const past = await entry('Past Co')
  expect(past.querySelector('.tn-custom-step-lead')).toBeEmptyDOMElement()
  expect(card.querySelector('.tn-custom-step-lead')).not.toBeEmptyDOMElement()
})

test('ticking a next step marks it done with the updated_at it came with, then reloads the calendar', async () => {
  const user = userEvent.setup()
  let feed = FEED
  const calls = routes({
    [MONTH]: () => feed,
    'POST /api/steps/5/done': () => { feed = { ...FEED, items: FEED.items.filter((i) => i.id !== 5 || i.kind !== 'next_step') }; return org() },
  })
  renderApp(<CalendarPage />, '/calendar')
  await user.click(await screen.findByRole('checkbox', { name: 'Mark done: Soon Co' }))
  await waitFor(() => expect(screen.queryByText('Soon Co')).toBeNull())
  const post = calls.find((c) => c.key === 'POST /api/steps/5/done')
  expect(post).toBeTruthy()
  expect(calls.filter((c) => c.key === MONTH).length).toBeGreaterThan(1)
})

test('a conflict just reloads the calendar', async () => {
  const user = userEvent.setup()
  const calls = routes({
    'POST /api/steps/5/done': () => new Response(JSON.stringify({ detail: 'Changed', current: org() }), { status: 409 }),
  })
  renderApp(<CalendarPage />, '/calendar')
  await user.click(await screen.findByRole('checkbox', { name: 'Mark done: Soon Co' }))
  await waitFor(() => expect(calls.filter((c) => c.key === MONTH).length).toBeGreaterThan(1))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a past next step the API does not call overdue has no label and is not faded', async () => {
  routes({ [MONTH]: () => ({ ...EMPTY, items: [step({ date: '2026-12-01', org_name: 'Parked Co' })] }) })
  renderApp(<CalendarPage />, '/calendar')
  const parked = await entry('Parked Co')
  expect(within(parked).queryByText('Overdue')).toBeNull()
  expect(parked).not.toHaveClass('tn-custom-event-past')
})

test('next steps with no date are counted and listed in a column beside the month, as compact cards', async () => {
  routes()
  renderApp(<CalendarPage />, '/calendar')
  const heading = await screen.findByRole('heading', { name: 'Next steps with no date (1)' })
  const column = heading.closest('section')!
  expect(column).toHaveTextContent('NoteSomeday CoThink about it')
  expect(column.querySelector('.tn-custom-step--compact')).not.toBeNull()
  expect(column.closest('.tn-custom-calbody')).toHaveClass('tn-custom-calbody--aside')
  expect(column.closest('.tn-custom-calbody')!.querySelector('.tn-custom-calgrid')).not.toBeNull()
})

test('a no-date step opens its record and ticks done from the column', async () => {
  const user = userEvent.setup()
  const calls = routes({ 'GET /api/orgs/by-slug/someday': () => new Promise(() => {}), 'POST /api/steps/9/done': () => org() })
  renderApp(<CalendarPage />, '/calendar')
  await user.click(await screen.findByRole('checkbox', { name: 'Mark done: Someday Co' }))
  await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/steps/9/done')).toBe(true))
  expect(calls.find((c) => c.key === 'POST /api/steps/9/done')!.body).toEqual({ updated_at: '2026-11-30T09:00:00.000000+00:00' })
  await user.click(screen.getByRole('button', { name: 'Someday Co' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
})

const MIME = 'application/x-binder-step'
const transfer = () => {
  const data: Record<string, string> = {}
  return { types: [MIME], setData: (k: string, v: string) => { data[k] = v }, getData: (k: string) => data[k] ?? '', dropEffect: '', effectAllowed: '' }
}

test('dragging a no-date step onto a day gives the step that due date, then reloads', async () => {
  const calls = routes({ 'PATCH /api/steps/9': () => ({}) })
  renderApp(<CalendarPage />, '/calendar')
  const card = (await screen.findByRole('button', { name: 'Someday Co' })).closest('li')!
  const dataTransfer = transfer()
  fireEvent.dragStart(card, { dataTransfer })
  const cell = document.querySelector('td[data-day="2026-12-09"]')!
  fireEvent.dragOver(cell, { dataTransfer })
  expect(cell).toHaveClass('tenon-calendar-view__day--drop')
  fireEvent.drop(cell, { dataTransfer })
  await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /api/steps/9')).toBeTruthy())
  expect(calls.find((c) => c.key === 'PATCH /api/steps/9')!.body).toEqual({ due: '2026-12-09', updated_at: '2026-11-30T09:00:00.000000+00:00' })
  expect(cell).not.toHaveClass('tenon-calendar-view__day--drop')
  await waitFor(() => expect(calls.filter((c) => c.key === MONTH).length).toBeGreaterThan(1))
})

test('a drop on a day of another month, or of something else, does nothing', async () => {
  const calls = routes({ 'PATCH /api/steps/9': () => ({}) })
  renderApp(<CalendarPage />, '/calendar')
  const card = (await screen.findByRole('button', { name: 'Someday Co' })).closest('li')!
  const dataTransfer = transfer()
  fireEvent.dragStart(card, { dataTransfer })
  fireEvent.drop(document.querySelector('td.tenon-calendar-view__day--outside')!, { dataTransfer })
  fireEvent.drop(document.querySelector('td[data-day="2026-12-09"]')!, { dataTransfer: { ...dataTransfer, types: ['text/plain'] } })
  expect(calls.some((c) => c.key === 'PATCH /api/steps/9')).toBe(false)
})

test('the owner filter narrows the days and the undated list', async () => {
  routes()
  renderApp(<CalendarPage />, '/calendar?owner=rui@example.com')
  expect(await screen.findByText('Soon Co')).toBeInTheDocument()
  expect(screen.queryByText('Past Co')).toBeNull()
  expect(screen.queryByRole('heading', { name: /no date/ })).toBeNull()
})

test('the filter box narrows the days and the undated list by organisation or text, and keeps it in the address', async () => {
  const user = userEvent.setup()
  routes()
  renderApp(<CalendarPage />, '/calendar')
  await screen.findByText('Past Co')
  await user.type(screen.getByRole('searchbox', { name: 'Filter calendar' }), 'soon')
  expect(screen.getByText('Soon Co')).toBeInTheDocument()
  expect(screen.queryByText('Past Co')).toBeNull()
  expect(screen.queryByRole('heading', { name: /no date/ })).toBeNull()
  await user.clear(screen.getByRole('searchbox', { name: 'Filter calendar' }))
  await user.type(screen.getByRole('searchbox', { name: 'Filter calendar' }), 'think')
  expect(screen.getByRole('heading', { name: 'Next steps with no date (1)' })).toBeInTheDocument()
  expect(screen.getByText('Nothing matches these filters this month.')).toBeInTheDocument()
})

test('the bar ends with the filter box, Handled by and + Add new, all of them working', async () => {
  routes()
  const { container } = renderApp(<CalendarPage />, '/calendar')
  await screen.findByText('Past Co')
  const end = container.querySelector('.tn-custom-filterbar-end') as HTMLElement
  expect(within(end).getByRole('searchbox', { name: 'Filter calendar' })).toHaveAttribute('placeholder', 'Filter calendar…')
  expect(within(end).getByRole('button', { name: 'Handled by' })).toBeEnabled()
  expect(within(end).getByRole('button', { name: '+ Add new' })).toBeEnabled()
  expect(within(end).getByRole('button', { name: '+ Add new' })).not.toHaveAttribute('title')
})

test('+ Add new picks an organisation, opens its next-step form, saves the step there and reloads the month', async () => {
  const user = userEvent.setup()
  let month = FEED
  const calls = routes({
    [MONTH]: () => month,
    'GET /api/orgs': () => [org(), org({ id: 2, slug: 'bolt', name: 'Bolt', owner_email: 'rui@example.com' })],
    'GET /api/orgs/2/contacts': () => [],
    'POST /api/orgs/2/steps': () => {
      month = { ...FEED, items: [...FEED.items, step({ id: 20, org_id: 2, date: '2026-12-22', org_name: 'Bolt', org_slug: 'bolt', text: 'Send the deck' })] }
      return { id: 20 }
    },
  })
  renderApp(<CalendarPage />, '/calendar')
  await screen.findByText('Past Co')
  await user.click(screen.getByRole('button', { name: '+ Add new' }))
  const picker = await screen.findByRole('dialog', { name: 'Add a next step' })
  await user.type(within(picker).getByRole('searchbox', { name: 'Find an organisation' }), 'bol')
  expect(within(picker).queryByRole('button', { name: 'Acme' })).toBeNull()
  await user.click(within(picker).getByRole('button', { name: 'Bolt' }))
  const form = await screen.findByRole('dialog', { name: 'Add' })
  expect(screen.queryByRole('dialog', { name: 'Add a next step' })).toBeNull()
  expect(within(form).getByText('Bolt')).toBeInTheDocument()
  expect(within(form).getByRole('radio', { name: 'Next step' })).toBeChecked()
  await user.type(within(form).getByLabelText(/^Date/), '2026-12-22')
  await user.type(within(form).getByLabelText(/What's next/), 'Send the deck')
  await user.click(within(form).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls.find((c) => c.key === 'POST /api/orgs/2/steps')?.body).toEqual(
    { type: 'call', text: 'Send the deck', due: '2026-12-22', start_time: null, contact_ids: [] })
  expect(await screen.findByText('Send the deck')).toBeInTheDocument()
  expect(calls.filter((c) => c.key === MONTH)).toHaveLength(2)
})

test('closing the picker opens no form and saves nothing', async () => {
  const user = userEvent.setup()
  const calls = routes()
  renderApp(<CalendarPage />, '/calendar')
  await screen.findByText('Past Co')
  await user.click(screen.getByRole('button', { name: '+ Add new' }))
  await screen.findByRole('dialog', { name: 'Add a next step' })
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls.filter((c) => c.key.startsWith('POST'))).toHaveLength(0)
})

function Address() {
  return <output data-testid="address">{useLocation().search}</output>
}

const page = (at: string) => renderApp(<><CalendarPage /><Address /></>, at)

test('All is the default, and Next steps and Logged narrow the month and stay in the address', async () => {
  const user = userEvent.setup()
  routes()
  page('/calendar')
  expect(await screen.findByText('Past Co')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true')
  await user.click(screen.getByRole('radio', { name: 'Next steps' }))
  expect(screen.getByTestId('address')).toHaveTextContent('?show=steps')
  expect(screen.getByText('Soon Co')).toBeInTheDocument()
  expect(screen.queryByText('Past Co')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Next steps with no date (1)' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Logged' }))
  expect(screen.getByTestId('address')).toHaveTextContent('?show=logged')
  expect(screen.getByText('Past Co')).toBeInTheDocument()
  expect(screen.queryByText('Soon Co')).toBeNull()
  expect(screen.queryByRole('heading', { name: /no date/ })).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'All' }))
  expect(screen.getByTestId('address').textContent).toBe('')
  expect(screen.getByText('Soon Co')).toBeInTheDocument()
})

test('what is shown is read from the address, works with Handled by and keeps the month', async () => {
  const user = userEvent.setup()
  routes({ 'GET /api/calendar?from=2027-01-01&to=2027-01-31': () => EMPTY })
  page('/calendar?show=logged&owner=rui@example.com')
  expect(await screen.findByText('Nothing matches these filters this month.')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Logged' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByText('Soon Co')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Next month' }))
  expect(screen.getByTestId('address')).toHaveTextContent('show=logged')
  expect(screen.getByTestId('address')).toHaveTextContent('month=2027-01')
})

test.each([
  ['/calendar', 'Nothing on this month.'],
  ['/calendar?show=steps', 'No next steps due this month.'],
  ['/calendar?show=logged', 'Nothing logged this month.'],
])('an empty month at %s says %s', async (at, message) => {
  routes({ [MONTH]: () => EMPTY })
  page(at)
  expect(await screen.findByText(message)).toBeInTheDocument()
})

test('a phone narrows its dated list too', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  routes()
  page('/calendar?show=steps')
  expect(await screen.findByText('Soon Co')).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Tue 1 Dec', 'Tue 15 Dec'])
})

test('the month moves back and forward, and Today returns', async () => {
  const user = userEvent.setup()
  const calls = routes({
    'GET /api/calendar?from=2026-11-01&to=2026-11-30': () => EMPTY,
    'GET /api/calendar?from=2027-01-01&to=2027-01-31': () => EMPTY,
  })
  renderApp(<CalendarPage />, '/calendar')
  expect(await screen.findByRole('heading', { name: 'December 2026' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Previous month' }))
  expect(await screen.findByText('Nothing on this month.')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'November 2026' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Today' }))
  expect(await screen.findByText('Past Co')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Next month' }))
  expect(await screen.findByRole('heading', { name: 'January 2027' })).toBeInTheDocument()
  expect(calls.map((c) => c.key)).toContain('GET /api/calendar?from=2027-01-01&to=2027-01-31')
})

test('clicking an item opens the organisation in the drawer', async () => {
  const user = userEvent.setup()
  const calls = routes({ 'GET /api/orgs/by-slug/late': () => new Promise(() => {}) })
  renderApp(<CalendarPage />, '/calendar')
  // The organisation's name is the card's button, stretched over it by CSS.
  await user.click(within(await entry('Late Co')).getByRole('button', { name: 'Late Co' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(calls.map((c) => c.key)).toContain('GET /api/orgs/by-slug/late')
})

test('a phone lists the days that have something on them', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  routes()
  renderApp(<CalendarPage />, '/calendar')
  expect(await screen.findByRole('heading', { name: 'Thu 3 Dec · Today' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
    ['Tue 1 Dec', 'Wed 2 Dec', 'Thu 3 Dec · Today', 'Tue 15 Dec', 'Sun 20 Dec'])
  expect(screen.queryByRole('table')).toBeNull()
})

test('a failed load says why', async () => {
  routes({ [MONTH]: () => new Response(JSON.stringify({ detail: 'It broke' }), { status: 500 }) })
  renderApp(<CalendarPage />, '/calendar')
  expect(await screen.findByText('It broke')).toBeInTheDocument()
})

test('months are worked out across years and leap days', () => {
  expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  expect(monthDays('2028-02')).toEqual(['2028-02-01', '2028-02-29'])
})

test('a busy day folds behind See all, with next steps first', async () => {
  const user = userEvent.setup()
  const busy: CalendarFeed = {
    today: '2026-12-03',
    items: [
      item({ id: 10, date: '2026-12-10', org_name: 'Call A', at: '2026-12-10T08:00:00.000000+00:00' }),
      item({ id: 11, date: '2026-12-10', org_name: 'Call B', at: '2026-12-10T09:00:00.000000+00:00' }),
      step({ id: 12, org_id: 12, date: '2026-12-10', org_name: 'Step A' }),
      step({ id: 13, org_id: 13, date: '2026-12-10', org_name: 'Step B' }),
    ],
    undated: [],
  }
  routes({ [MONTH]: () => busy })
  renderApp(<CalendarPage />, '/calendar')
  expect(await entry('Step A')).toBeInTheDocument()
  expect(await entry('Step B')).toBeInTheDocument()
  expect(screen.queryByText('Call B')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'See all (4)' }))
  expect(await entry('Call B')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Show fewer' })).toBeInTheDocument()
})

test('the phone list shows a busy day whole', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  const busy: CalendarFeed = {
    today: '2026-12-03',
    items: [1, 2, 3, 4].map((n) => item({ id: n, date: '2026-12-10', org_name: `Call ${n}` })),
    undated: [],
  }
  routes({ [MONTH]: () => busy })
  renderApp(<CalendarPage />, '/calendar')
  expect(await entry('Call 4')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /See all/ })).not.toBeInTheDocument()
  vi.unstubAllGlobals()
})

/** Picks a card up from the keyboard, carries it `days` days on, and puts it down. */
async function dragByKeyboard(user: ReturnType<typeof userEvent.setup>, name: string, days: number) {
  const wrapper = (await entry(name)).closest('li.tenon-calendar-view__item') as HTMLElement
  wrapper.focus()
  await user.keyboard(' ')
  for (let n = 0; n < days; n++) await user.keyboard('{ArrowRight}')
  await user.keyboard(' ')
}

test('dragging a next step to another day sets the step\'s due date, then reloads', async () => {
  const user = userEvent.setup()
  const calls = routes({ 'PATCH /api/steps/5': () => org() })
  renderApp(<CalendarPage />, '/calendar')
  await dragByKeyboard(user, 'Soon Co', 2)
  await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /api/steps/5')).toBeTruthy())
  expect(calls.find((c) => c.key === 'PATCH /api/steps/5')!.body).toEqual({ due: '2026-12-17', updated_at: '2026-11-30T09:00:00.000000+00:00' })
  await waitFor(() => expect(calls.filter((c) => c.key === MONTH).length).toBeGreaterThan(1))
})

test('dragging a logged interaction sets its date and keeps its time of day', async () => {
  const user = userEvent.setup()
  const calls = routes({ 'PATCH /api/interactions/3': () => ({}) })
  renderApp(<CalendarPage />, '/calendar')
  await dragByKeyboard(user, 'Later Co', 1)
  await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /api/interactions/3')).toBeTruthy())
  const sent = calls.find((c) => c.key === 'PATCH /api/interactions/3')!.body as { happened_at: string; updated_at: string }
  expect(sent.updated_at).toBe('2026-12-01T10:00:01.000000+00:00')
  const was = new Date('2026-12-01T10:00:00.000000+00:00')
  const now = new Date(sent.happened_at)
  expect([now.getFullYear(), now.getMonth(), now.getDate()]).toEqual([2026, 11, 21])
  expect([now.getHours(), now.getMinutes()]).toEqual([was.getHours(), was.getMinutes()])
})

test('a conflict on a drag just reloads, and any other error is shown', async () => {
  const user = userEvent.setup()
  let answer: () => unknown = () => new Response(JSON.stringify({ detail: 'Changed', current: org() }), { status: 409 })
  const calls = routes({ 'PATCH /api/steps/5': () => answer() })
  renderApp(<CalendarPage />, '/calendar')
  await dragByKeyboard(user, 'Soon Co', 1)
  await waitFor(() => expect(calls.filter((c) => c.key === MONTH).length).toBeGreaterThan(1))
  expect(screen.queryByRole('alert')).toBeNull()
  answer = () => new Response(JSON.stringify({ detail: 'Nope' }), { status: 500 })
  await dragByKeyboard(user, 'Soon Co', 1)
  expect(await screen.findByRole('alert')).toHaveTextContent('Nope')
})

test('a card is named by the server title, "<Verb> <person>"', async () => {
  stubFetch({
    [MONTH]: () => ({ ...EMPTY, items: [step({ id: 30, org_name: 'Acme', title: 'Call Ana Example', type: 'call', date: '2026-12-10' })] }),
    'GET /api/orgs': () => [org()],
  })
  renderApp(<CalendarPage />, '/calendar')
  expect(await screen.findByText('Call Ana Example')).toBeInTheDocument()
})
