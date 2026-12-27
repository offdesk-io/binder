import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { reportWindowStart } from '../lib/periods'
import { activity, AT, keyPerson, org, suggestion, trends } from '../test/fixtures'
import type { UpcomingStep } from '../api/types'
import { renderApp, stubFetch } from '../test/render'
import { HomePage } from './HomePage'

/** The charts' request at the default period. The date in the address moves with today. */
const NO_TRENDS = { [`GET /api/trends?since=${reportWindowStart('30')}&by=week`]: () => trends() }

test('shows what needs attention, with its reasons, and recent activity', async () => {
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [org({ value_estimate: 1000 }), org({ id: 2, kind: 'client', status: 'active' })],
    'GET /api/attention': () => [
      { org: org({ next_step: 'Send the deck', next_step_due: '2000-01-01' }), reasons: ['overdue', 'quiet'] },
    ],
    'GET /api/activity?limit=30': () => [
      activity(),
      activity({ kind: 'interaction', id: 2, type: 'call', summary: 'Rang about rates', from_status: null, to_status: null }),
      activity({ kind: 'interaction', id: 3, type: 'message', channel: 'sms', summary: 'Sent the address', from_status: null, to_status: null }),
    ],
  })
  renderApp(<HomePage />)
  expect(await screen.findByRole('link', { name: 'Acme' })).toHaveAttribute('href', '/o/acme')
  expect(screen.getByText('Next step overdue')).toBeInTheDocument()
  expect(screen.getByText('No contact in 14 days')).toBeInTheDocument()
  expect(screen.queryByText('1 Jan 2000')).toBeNull()
  expect(screen.getByText('Next step overdue')).toHaveAttribute('data-variant', 'urgent')
  expect(screen.getByText('Open pipeline now').closest('[data-slot="stat"]')).not.toBeNull()
  expect(await screen.findByText('€1,000')).toBeInTheDocument()
  expect(screen.getByText('1 with a missed next step')).toBeInTheDocument()
  expect(await screen.findByText('Moved from Lead to Contacted')).toBeInTheDocument()
  expect(screen.getByText('Call: Rang about rates')).toBeInTheDocument()
  expect(screen.getByText('Text message: Sent the address')).toBeInTheDocument()
  const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'))
  expect(hrefs).toContain('/o/bolt#i-2')
  expect(hrefs).toContain('/o/bolt')
})

test('the activity feed names who did it, in full when they are on the team and by email otherwise', async () => {
  stubFetch({
    ...NO_TRENDS,
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [
      activity({ by_email: 'rui@example.com' }),
      activity({ id: 2, by_email: 'old.hand@example.com' }),
    ],
  })
  renderApp(<HomePage />)
  expect(await screen.findByText(/^Rui · /)).toBeInTheDocument()
  expect(screen.getByText(/^old\.hand · /)).toBeInTheDocument()
})

test('a long Recent activity offers Show all, which keeps focus and switches back', async () => {
  localStorage.setItem('binder-appearance', 'offdesk')
  const user = userEvent.setup()
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [org()],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => Array.from({ length: 11 }, (_, i) => activity({ id: i + 1 })),
  })
  renderApp(<HomePage />)
  const button = await screen.findByRole('button', { name: 'Show all' })
  const list = button.previousElementSibling!
  expect(within(list as HTMLElement).getAllByRole('listitem')).toHaveLength(10)
  expect(button).toHaveAttribute('aria-expanded', 'false')
  await user.click(button)
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(button).toHaveTextContent('Show less')
  expect(button).toHaveFocus()
  expect(within(list as HTMLElement).getAllByRole('listitem')).toHaveLength(11)
  localStorage.removeItem('binder-appearance')
})

test('ten rows of Recent activity need no Show all', async () => {
  localStorage.setItem('binder-appearance', 'offdesk')
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [org()],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => Array.from({ length: 10 }, (_, i) => activity({ id: i + 1 })),
  })
  renderApp(<HomePage />)
  await screen.findAllByRole('link', { name: 'Bolt' })
  expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull()
  localStorage.removeItem('binder-appearance')
})

test('says so when nothing needs attention', async () => {
  stubFetch({ 'GET /api/attention': () => [], 'GET /api/activity?limit=30': () => [] })
  renderApp(<HomePage />)
  expect(await screen.findByText('Nothing needs you today.')).toBeInTheDocument()
  expect(await screen.findByText('Nothing has happened yet.')).toBeInTheDocument()
})

test('Home has a visually hidden title: the tab says where you are', async () => {
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [org()],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
  })
  renderApp(<HomePage />)
  await screen.findByText('Open pipeline now')
  expect(screen.getByRole('heading', { level: 1 })).toHaveClass('sr-only')
})

test('the six figures sit in one panel', async () => {
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [org()],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
  })
  renderApp(<HomePage />)
  const panel = await screen.findByTestId('figures')
  expect(within(panel).getByText('Open pipeline now')).toBeInTheDocument()
  expect(within(panel).getByText('Needs attention now')).toBeInTheDocument()
  expect(within(panel).getByText('Active clients now')).toBeInTheDocument()
})

test('a card under Needs attention opens the drawer', async () => {
  const user = userEvent.setup()
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [org()],
    'GET /api/attention': () => [{ org: org({ next_step: 'Send the deck', next_step_due: '2000-01-01' }), reasons: ['overdue'] }],
    'GET /api/activity?limit=30': () => [],
    'GET /api/orgs/by-slug/acme': () => org(),
    'GET /api/orgs/1/contacts': () => [],
    'GET /api/orgs/1/timeline': () => [],
    'GET /api/orgs/1/research': () => [],
    'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: '2026-01-01T00:00:00Z', error: null, refreshing: false }),
  })
  renderApp(<HomePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
})

test('a quiet key person is under Needs attention after the organisations, linking to them', async () => {
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [],
    'GET /api/attention': () => [
      { org: org({ next_step_due: '2000-01-01' }), reasons: ['overdue'] },
      { contact: keyPerson({ id: 8, name: 'Marta Example', role: 'Head of ops', org_name: 'Bolt', org_slug: 'bolt' }), reasons: ['quiet_connector'] },
      { contact: keyPerson({ id: 9, name: 'Rita Example', connector: false, org_name: 'Rita Example', org_slug: 'rita',
        referrer: { id: 4, slug: 'rita', name: 'Rita Example', status: 'active' } }), reasons: ['quiet_connector'] },
    ],
    'GET /api/activity?limit=30': () => [],
  })
  renderApp(<HomePage />)
  const marta = await screen.findByRole('link', { name: 'Marta Example' })
  expect(marta).toHaveAttribute('href', '/c/8')
  const card = marta.closest('[data-slot="item-card"]') as HTMLElement
  expect(within(card).getByRole('img', { name: 'Key person' })).toBeInTheDocument()
  expect(within(card).getByText('No contact in 90 days')).toHaveAttribute('data-variant', 'warning')
  expect(within(card).getByText(/Head of ops/)).toBeInTheDocument()
  const rita = screen.getByRole('link', { name: 'Rita Example' }).closest('[data-slot="item-card"]') as HTMLElement
  expect(within(rita).getByText('Referrer')).toBeInTheDocument()
  const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
  expect(titles).toEqual(['Acme', '★Marta Example', '★Rita Example'])
  // They count towards Needs attention, and not towards a missed next step.
  expect(within(tile('Needs attention now')).getByText('3')).toBeInTheDocument()
  expect(within(tile('Needs attention now')).getByText('1 with a missed next step')).toBeInTheDocument()
})

test('three charts sit under one period picker, 30 days by default, and the choice is remembered', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({
    ...NO_TRENDS,
    [`GET /api/trends?since=${reportWindowStart('7')}&by=day`]: () => trends({ by: 'day', interactions: { total: [7, 0], call: [7, 0] } }),
    'GET /api/trends?by=week': () => trends(),
    'GET /api/orgs': () => [],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
  })
  const { unmount } = renderApp(<HomePage />)
  for (const name of ['Leads into clients', 'Referrers and partners', 'Messages and touch points']) {
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
  }
  expect(screen.getByRole('radio', { name: '30d' })).toBeChecked()
  for (const name of ['Won 1', 'Any step forward 5', 'Referrers forward 2', 'Partners forward 1', 'Total 4', 'Meeting 0']) {
    expect(screen.getByRole('button', { name })).toBeInTheDocument()
  }
  await user.click(screen.getByRole('radio', { name: '7d' }))
  expect(await screen.findByRole('button', { name: 'Total 7' })).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'All' }))
  expect(await screen.findByRole('button', { name: 'Total 4' })).toBeInTheDocument()
  expect(calls.map((c) => c.key)).toContain('GET /api/trends?by=week')
  unmount()
  renderApp(<HomePage />)
  expect(await screen.findByRole('radio', { name: 'All' })).toBeChecked()
  localStorage.clear()
})

/** The figure and caption of the tile under `eyebrow`. */
const tile = (eyebrow: string) => screen.getByText(eyebrow).closest('[data-slot="stat"]') as HTMLElement

test('the period picker sits above the panel and moves the three figures over time, not today\'s', async () => {
  const user = userEvent.setup()
  stubFetch({
    ...NO_TRENDS,
    [`GET /api/trends?since=${reportWindowStart('7')}&by=day`]: () => trends({ by: 'day', interactions: { total: [7, 2] }, leads: { forward: [3, 0], won: [2, 0] } }),
    'GET /api/trends?by=week': () => trends(),
    'GET /api/orgs': () => [org({ value_estimate: 1000 })],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
  })
  renderApp(<HomePage />)
  expect(screen.getByRole('radiogroup', { name: 'Period' }).closest('[data-slot="filterbar"]')).not.toBeNull()
  expect(await screen.findByText('€1,000')).toBeInTheDocument()
  await waitFor(() => expect(tile('Touch points')).toHaveTextContent('4Past 30 days'))
  expect(tile('Steps forward')).toHaveTextContent('5Past 30 days')
  expect(tile('Leads won')).toHaveTextContent('1Past 30 days')
  await user.click(screen.getByRole('radio', { name: '7d' }))
  await waitFor(() => expect(tile('Touch points')).toHaveTextContent('9Past 7 days'))
  expect(tile('Steps forward')).toHaveTextContent('3Past 7 days')
  expect(tile('Leads won')).toHaveTextContent('2Past 7 days')
  expect(tile('Open pipeline now')).toHaveTextContent('€1,000')
  await user.click(screen.getByRole('radio', { name: 'All' }))
  await waitFor(() => expect(tile('Touch points')).toHaveTextContent('4All time'))
  localStorage.clear()
})

test('the caption stays with the numbers on screen until the new period\'s land', async () => {
  const user = userEvent.setup()
  let land = () => {}
  stubFetch({
    ...NO_TRENDS,
    [`GET /api/trends?since=${reportWindowStart('7')}&by=day`]: () =>
      new Promise((resolve) => { land = () => resolve(trends({ by: 'day', interactions: { total: [7, 2] } })) }),
    'GET /api/orgs': () => [],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
  })
  renderApp(<HomePage />)
  await waitFor(() => expect(tile('Touch points')).toHaveTextContent('4Past 30 days'))
  await user.click(screen.getByRole('radio', { name: '7d' }))
  expect(screen.getByRole('radio', { name: '7d' })).toBeChecked()
  expect(tile('Touch points')).toHaveTextContent('4Past 30 days')
  land()
  await waitFor(() => expect(tile('Touch points')).toHaveTextContent('9Past 7 days'))
  localStorage.clear()
})

test('a failed trends load leaves today\'s figures, and failed records leave the timeframe\'s', async () => {
  const fail = () => new Response(JSON.stringify({ detail: 'Broken' }), { status: 500 })
  const base = { 'GET /api/attention': () => [], 'GET /api/activity?limit=30': () => [] }
  const { unmount } = (stubFetch({ ...base, [`GET /api/trends?since=${reportWindowStart('30')}&by=week`]: fail, 'GET /api/orgs': () => [org({ value_estimate: 1000 })] }), renderApp(<HomePage />))
  expect(await screen.findByText('€1,000')).toBeInTheDocument()
  await waitFor(() => expect(tile('Touch points')).toHaveTextContent('–'))
  unmount()
  stubFetch({ ...base, ...NO_TRENDS, 'GET /api/orgs': fail })
  renderApp(<HomePage />)
  await waitFor(() => expect(tile('Touch points')).toHaveTextContent('4Past 30 days'))
  expect(tile('Open pipeline now')).toHaveTextContent('–')
})

const step = (o: Partial<UpcomingStep> = {}): UpcomingStep => ({
  id: 1, type: 'call', channel: null, text: 'Ring about rates', due: '2000-01-01', start_time: null, duration_minutes: null, updated_at: AT, org_id: 1, org_name: 'Acme', org_slug: 'acme', overdue: true, ...o,
})

test('Next steps follows Recent activity and Needs attention, and lists the steps as the server ordered them', async () => {
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
    'GET /api/steps/upcoming?limit=10': () => [
      step(),
      step({ id: 2, org_id: 2, org_name: 'Bolt', org_slug: 'bolt', text: 'Send the deck', due: '2999-01-01', overdue: false }),
      step({ id: 3, org_id: 3, org_name: 'Cobalt', org_slug: 'cobalt', text: 'Think about it', due: null, overdue: false }),
    ],
  })
  renderApp(<HomePage />)
  expect(await screen.findByText('Ring about rates')).toBeInTheDocument()
  const heads = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  const at = heads.findIndex((h) => h?.startsWith('Next steps'))
  expect(heads[at - 1]).toMatch(/^Needs attention/)
  expect(heads[at - 2]).toMatch(/^Recent activity/)
  const rows = screen.getAllByRole('link', { name: /^(Acme|Bolt|Cobalt)$/ }).map((l) => l.textContent)
  expect(rows).toEqual(['Acme', 'Bolt', 'Cobalt'])
  expect(screen.getByText('1 Jan 2000')).toBeInTheDocument()
  expect(screen.getByText('No date')).toBeInTheDocument()
  expect(screen.getByText('Send the deck')).toBeInTheDocument()
  expect(screen.getAllByRole('checkbox')).toHaveLength(3)
})

test('a row under Next steps opens the drawer, and an empty list says so', async () => {
  const user = userEvent.setup()
  const base = {
    ...NO_TRENDS,
    'GET /api/orgs': () => [org()],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
  }
  stubFetch({
    ...base,
    'GET /api/steps/upcoming?limit=10': () => [step()],
    'GET /api/orgs/by-slug/acme': () => org(),
    'GET /api/orgs/1/contacts': () => [],
    'GET /api/orgs/1/timeline': () => [],
    'GET /api/orgs/1/research': () => [],
    'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: '2026-01-01T00:00:00Z', error: null, refreshing: false }),
  })
  const { unmount } = renderApp(<HomePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  unmount()
  stubFetch({ ...base, 'GET /api/steps/upcoming?limit=10': () => [] })
  renderApp(<HomePage />)
  expect(await screen.findByText('No steps planned.')).toBeInTheDocument()
})

test('the open suggested messages are listed with their organisation, and Mark sent reloads them', async () => {
  const user = userEvent.setup()
  let open = true
  stubFetch({
    ...NO_TRENDS,
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
    'GET /api/suggestions?limit=100': () => (open ? [suggestion({ org_name: 'Bolt', org_slug: 'bolt' })] : []),
    'POST /api/suggestions/9/sent': () => { open = false; return suggestion({ state: 'sent' }) },
  })
  renderApp(<HomePage />)
  expect(await screen.findByRole('heading', { name: /Costs one message, already written/ })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Bolt' })).toHaveAttribute('href', '/o/bolt')
  await user.click(screen.getByRole('button', { name: 'Mark sent for Bolt' }))
  await waitFor(() => expect(screen.queryByRole('heading', { name: /Costs one message/ })).toBeNull())
})

test('with no suggested messages the group is not drawn', async () => {
  stubFetch({ ...NO_TRENDS, 'GET /api/attention': () => [], 'GET /api/activity?limit=30': () => [], 'GET /api/suggestions?limit=100': () => [] })
  renderApp(<HomePage />)
  expect(await screen.findByText('Nothing needs you today.')).toBeInTheDocument()
  expect(screen.queryByText(/Costs one message/)).toBeNull()
})

test('the suggested messages column comes after Next steps, in the same row', async () => {
  stubFetch({
    ...NO_TRENDS,
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
    'GET /api/suggestions?limit=100': () => [suggestion({ org_name: 'Bolt', org_slug: 'bolt' })],
  })
  renderApp(<HomePage />)
  await screen.findByRole('heading', { name: /Costs one message, already written/ })
  const heads = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent ?? '')
  const order = ['Recent activity', 'Needs attention', 'Next steps', 'Costs one message'].map((t) => heads.findIndex((h) => h.startsWith(t)))
  expect(order.every((i) => i >= 0)).toBe(true)
  expect(order).toEqual([...order].sort((a, b) => a - b))
})

test('a tick under Next steps marks that step done against its own updated_at, then loads the lists again', async () => {
  const user = userEvent.setup()
  let listed = 0
  const calls = stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [],
    'GET /api/suggestions?limit=100': () => [],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
    'GET /api/steps/upcoming?limit=10': () => (listed++ === 0 ? [step({ updated_at: '2026-12-01T09:00:00.000000+00:00' })] : []),
    'POST /api/steps/1/done': () => org(),
  })
  renderApp(<HomePage />)
  await user.click(await screen.findByRole('checkbox', { name: 'Mark done: Ring about rates' }))
  expect(await screen.findByText('No steps planned.')).toBeInTheDocument()
  expect(calls.find((c) => c.key === 'POST /api/steps/1/done')!.body).toEqual({ updated_at: '2026-12-01T09:00:00.000000+00:00' })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a stale tick under Next steps reloads without an error', async () => {
  const user = userEvent.setup()
  stubFetch({
    ...NO_TRENDS,
    'GET /api/orgs': () => [],
    'GET /api/suggestions?limit=100': () => [],
    'GET /api/attention': () => [],
    'GET /api/activity?limit=30': () => [],
    'GET /api/steps/upcoming?limit=10': () => [step()],
    'POST /api/steps/1/done': () => new Response(JSON.stringify({ detail: 'Changed' }), { status: 409 }),
  })
  renderApp(<HomePage />)
  await user.click(await screen.findByRole('checkbox', { name: 'Mark done: Ring about rates' }))
  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Mark done: Ring about rates' })).toBeEnabled())
  expect(screen.queryByRole('alert')).toBeNull()
})
