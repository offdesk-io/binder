import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Layout } from '../app/Layout'
import { ViewRoute } from '../app/ViewRoute'
import { PARTNERS_KIND } from '../lib/views'
import { AT, org } from '../test/fixtures'
import { layOut, send } from '../test/board'
import { renderApp, stubFetch } from '../test/render'
import { PartnersPage } from './PartnersPage'

const pixel = org({ id: 11, name: 'Pixel Partners', slug: 'pixel', kind: 'partner', status: 'identified', value_estimate: 4000 })
const nap = org({ id: 13, name: 'Nap Ltd', slug: 'nap', kind: 'partner', status: 'paused' })
const rita = org({
  id: 14, name: 'Rita Example', slug: 'rita', kind: 'referrer', status: 'in_talks', works_at: 'Costa Kilns',
  next_step: 'Buy her lunch', owner_email: 'rui@example.com',
  introduced: [{ id: 2, slug: 'bolt', name: 'Bolt', kind: 'lead', status: 'lead' }],
})
const detail = (o: ReturnType<typeof org>) => ({
  [`GET /api/orgs/by-slug/${o.slug}`]: () => o,
  [`GET /api/orgs/${o.id}/contacts`]: () => [],
  [`GET /api/orgs/${o.id}/timeline`]: () => [],
  [`GET /api/orgs/${o.id}/research`]: () => [],
  [`GET /api/orgs/${o.id}/work`]: () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
})
const routes = {
  'GET /api/orgs?kind=partner&sort=board': () => [pixel, nap],
  'GET /api/orgs?kind=referrer&sort=board': () => [rita],
  'GET /api/orgs?kind=partner&sort=name': () => [],
  'GET /api/orgs?kind=referrer&sort=name': () => [],
}

// The board is the default, so most tests here, which are about the list, start with the list chosen.
beforeEach(() => localStorage.setItem('binder.partners.layout', 'list'))
afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

function inLayout(path = '/partners') {
  return renderApp(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/partners/:view?" element={<ViewRoute choice={PARTNERS_KIND}><PartnersPage /></ViewRoute>} />
      </Route>
    </Routes>,
    path,
  )
}

const asReferrers = () => localStorage.setItem('binder.partners.kind', 'referrer')
// The page sits behind the drawer, which hides it from the accessibility tree while open.
const table = (name: string) => screen.getByRole('table', { name, hidden: true })
const stageNames = (name: string) =>
  within(table(name)).getAllByRole('rowheader').map((h) => h.querySelector('[data-slot="stage-name"]')?.textContent)

test('on a phone the Partners list table keeps to the screen, so a long summary truncates with dots', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }))
  const long = org({ ...pixel, summary: 'A very long summary that would widen an automatic-layout table past the phone screen edge' })
  stubFetch({ ...routes, 'GET /api/orgs?kind=partner&sort=board': () => [long, nap] })
  renderApp(<PartnersPage />, '/partners')
  await screen.findByRole('link', { name: 'Pixel Partners' })
  // A phone's table has no column heads and one column, so it is fixed to its container's width; the summary's
  // own truncate then has a width to cut at, and the dots show.
  expect(document.querySelector('[data-slot="table"]')!.className).toContain('table-fixed')
  expect(screen.getByText(/A very long summary/).className).toContain('truncate')
})

test('a Partners and Referrers switch shows one group at a time, Partners first, each over its own statuses from meta', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PartnersPage />, '/partners')
  await screen.findByRole('link', { name: 'Pixel Partners' })
  expect(screen.getAllByRole('radio', { name: /^(Partners|Referrers)$/ }).map((r) => r.getAttribute('aria-label') ?? r.textContent))
    .toEqual(['Partners', 'Referrers'])
  expect(screen.getByRole('radio', { name: 'Partners' })).toBeChecked()
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Partners'])
  expect(screen.queryByRole('link', { name: 'Rita Example' })).toBeNull()
  expect(stageNames('Partners by stage')).toEqual(['Identified', 'Contacted', 'In talks', 'Terms sent', 'Active', 'Paused', 'Dropped'])
  expect(within(table('Partners by stage')).getByRole('button', { name: /^Dropped/ })).toHaveAttribute('aria-expanded', 'false')
  await user.click(screen.getByRole('radio', { name: 'Referrers' }))
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Referrers'])
  expect(screen.queryByRole('link', { name: 'Pixel Partners' })).toBeNull()
  expect(stageNames('Referrers by stage')).toEqual(['Identified', 'Contacted', 'In talks', 'Terms sent', 'Active', 'Paused', 'Dropped'])
  expect(localStorage.getItem('binder.partners.kind')).toBe('referrers')
})

test('the filter bar is in the order of Leads, and the board is the default', async () => {
  localStorage.clear()
  // Kept by the version that opened on the list.
  localStorage.setItem('binder.partners.view', 'list')
  stubFetch(routes)
  const { container } = renderApp(<PartnersPage />, '/partners')
  await screen.findByRole('link', { name: 'Pixel Partners' })
  const bar = container.querySelector('[data-slot="filterbar"]') as HTMLElement
  expect([...within(bar).getAllByRole('radiogroup')].map((g) => g.getAttribute('aria-label'))).toEqual(['View', 'Kind'])
  expect(screen.getByRole('radio', { name: 'Board' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByRole('table')).toBeNull()
  // The group's heading is for screen readers only, and still names its section.
  expect(screen.getByRole('heading', { name: 'Partners', level: 2 })).toHaveClass('sr-only')
  expect(screen.getByRole('region', { name: 'Partners' })).toBeInTheDocument()
})

test('the switch is remembered', async () => {
  asReferrers()
  stubFetch(routes)
  renderApp(<PartnersPage />, '/partners')
  expect(await screen.findByRole('link', { name: 'Rita Example' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Referrers' })).toBeChecked()
})

test('each list has its own columns, and a referrer row fills them', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PartnersPage />, '/partners')
  await screen.findByRole('link', { name: 'Pixel Partners' })
  const heads = (name: string) => within(table(name)).getAllByRole('columnheader').map((h) => h.textContent)
  expect(heads('Partners by stage')).toEqual(['Name', 'Sector', 'Summary', 'Value', 'Handled by', 'Last contact'])
  await user.click(screen.getByRole('radio', { name: 'Referrers' }))
  expect(heads('Referrers by stage')).toEqual(['Name', 'Works at', 'Introduced', 'Next step', 'Handled by', 'Last contact'])
  const row = screen.getByRole('link', { name: 'Rita Example' }).closest('tr')!
  // The Handled by cell starts with the owner's avatar; its initials are left out of the comparison.
  const text = (c: HTMLElement) => {
    const copy = c.cloneNode(true) as HTMLElement
    copy.querySelectorAll('[data-slot=avatar]').forEach((a) => a.remove())
    return copy.textContent
  }
  expect(Array.from(row.cells).map(text)).toEqual(['Rita Example', 'Costa Kilns', '1', 'Buy her lunch', 'Rui', 'never'])
})

test('the page counts partners and referrers by those names', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PartnersPage />, '/partners')
  await screen.findByRole('link', { name: 'Pixel Partners' })
  expect(within(table('Partners by stage')).getByRole('button', { name: /^Paused/ })).toHaveAccessibleName(expect.stringContaining('1 partner'))
  await user.click(screen.getByRole('radio', { name: 'Referrers' }))
  expect(within(table('Referrers by stage')).getByRole('button', { name: /^In talks/ })).toHaveAccessibleName(expect.stringContaining('1 referrer'))
  expect(within(table('Referrers by stage')).getByRole('button', { name: /^Active/ })).toHaveAccessibleName(expect.stringContaining('0 referrers'))
  expect(document.body.textContent).not.toMatch(/organisation/i)
})

test('folding a stage in one group leaves the other alone', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PartnersPage />, '/partners')
  await screen.findByRole('link', { name: 'Pixel Partners' })
  await user.click(within(table('Partners by stage')).getByRole('button', { name: /^In talks/ }))
  await user.click(screen.getByRole('radio', { name: 'Referrers' }))
  expect(within(table('Referrers by stage')).getByRole('button', { name: /^In talks/ })).toHaveAttribute('aria-expanded', 'true')
  expect(localStorage.getItem('binder.pipeline.fold.partner.in_talks')).toBe('closed')
})

test('the filter narrows the shown group, by where a referrer works too', async () => {
  const user = userEvent.setup()
  asReferrers()
  stubFetch(routes)
  renderApp(<PartnersPage />, '/partners')
  const find = await screen.findByRole('searchbox', { name: 'Filter referrers' })
  await user.type(find, 'kilns')
  expect(screen.getByRole('link', { name: 'Rita Example' })).toBeInTheDocument()
  await user.clear(find)
  await user.type(find, 'zzz')
  expect(screen.queryByRole('link', { name: 'Rita Example' })).toBeNull()
  expect(screen.getByText('Nothing matches these filters.')).toBeInTheDocument()
})

test('an empty group says so and keeps Add new', async () => {
  asReferrers()
  stubFetch({ ...routes, 'GET /api/orgs?kind=referrer&sort=board': () => [] })
  renderApp(<PartnersPage />, '/partners')
  expect(await screen.findByText('No referrers yet.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add new' })).toBeInTheDocument()
})

test('Add new on Referrers opens the New form on Person, and the new one shows and opens', async () => {
  const user = userEvent.setup()
  const made = org({ id: 15, name: 'Zed', slug: 'zed', kind: 'referrer', status: 'identified' })
  const calls = stubFetch({ ...routes, ...detail(made), 'POST /api/orgs': () => made })
  inLayout()
  await user.click(await screen.findByRole('radio', { name: 'Referrers' }))
  await user.click(await screen.findByRole('button', { name: 'Add new' }))
  const form = within(screen.getByRole('dialog'))
  expect(form.getByRole('radio', { name: 'Person' })).toHaveAttribute('aria-checked', 'true')
  await user.type(form.getByLabelText(/^Name/), 'Zed')
  await user.click(form.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('dialog', { name: 'Zed' })).toBeInTheDocument()
  expect(calls.find((c) => c.key === 'POST /api/orgs')!.body).toMatchObject({ kind: 'referrer' })
  expect(within(table('Referrers by stage')).getByRole('link', { name: 'Zed', hidden: true })).toBeInTheDocument()
})

test('adding a referrer from the Partners view switches to Referrers', async () => {
  const user = userEvent.setup()
  const made = org({ id: 15, name: 'Zed', slug: 'zed', kind: 'referrer', status: 'identified' })
  stubFetch({ ...routes, ...detail(made), 'POST /api/orgs': () => made })
  inLayout()
  await user.click(await screen.findByRole('button', { name: 'Add new' }))
  const form = within(screen.getByRole('dialog'))
  await user.click(form.getByRole('radio', { name: 'Person' }))
  await user.type(form.getByLabelText(/^Name/), 'Zed')
  await user.click(form.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('dialog', { name: 'Zed' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Referrers', hidden: true })).toBeChecked()
  expect(within(table('Referrers by stage')).getByRole('link', { name: 'Zed', hidden: true })).toBeInTheDocument()
})

test('an ?org= link to a referrer switches to Referrers', async () => {
  stubFetch({ ...routes, ...detail(rita) })
  renderApp(<PartnersPage />, '/partners?org=rita')
  expect(await screen.findByRole('dialog', { name: 'Rita Example' })).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Referrers', hidden: true })).toBeChecked())
})

test('Add new on Partners opens the New form as a partner', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  inLayout()
  await user.click(await screen.findByRole('button', { name: 'Add new' }))
  expect(within(screen.getByRole('dialog')).getByRole('radio', { name: 'Partner' })).toHaveAttribute('aria-checked', 'true')
})

const dt = () => ({ setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: '', dropEffect: '' })
const board = (name: string) => screen.getByLabelText(name)
const columnOf = (name: string, column: string) =>
  within(board(name)).getByRole('heading', { name: column, level: 3 }).closest('[data-slot=board-column]') as HTMLElement

async function openBoards(more: Parameters<typeof stubFetch>[0] = {}) {
  localStorage.setItem('binder.partners.layout', 'board')
  const calls = stubFetch({ ...routes, ...more })
  inLayout()
  await screen.findByRole('link', { name: 'Pixel Partners' })
  return calls
}

function drag(card: string, name: string, to: string) {
  const el = screen.getByRole('link', { name: card }).closest('[draggable="true"]') as HTMLElement
  const body = columnOf(name, to).querySelector('[data-slot=board-column-body]') as HTMLElement
  fireEvent.dragStart(el, { dataTransfer: dt() })
  fireEvent.dragOver(body, { dataTransfer: dt() })
  fireEvent.drop(body, { dataTransfer: dt() })
}

test('Board: dragging between stages saves the stage and the place', async () => {
  const calls = await openBoards({ 'POST /api/orgs/11/move': () => ({ ...pixel, status: 'in_talks', updated_at: 'later' }) })
  drag('Pixel Partners', 'Partners by stage', 'In talks')
  await waitFor(() => expect(calls.filter((c) => c.key === 'POST /api/orgs/11/move')).toHaveLength(1))
  expect(calls.find((c) => c.key === 'POST /api/orgs/11/move')!.body).toEqual({ status: 'in_talks', updated_at: AT, before: null, after: null })
  expect(within(columnOf('Partners by stage', 'In talks')).getByRole('link', { name: 'Pixel Partners' })).toBeInTheDocument()
})

test('Board: a card moved again before its save is back is saved in the last stage', async () => {
  const waiting: (() => void)[] = []
  const calls = await openBoards({
    'POST /api/orgs/11/move': (body: unknown) => new Promise((done) => {
      const { status, updated_at } = body as { status: string; updated_at: string }
      waiting.push(() => done({ ...pixel, status, updated_at: `${updated_at}+` }))
    }),
  })
  drag('Pixel Partners', 'Partners by stage', 'In talks')
  drag('Pixel Partners', 'Partners by stage', 'Active')
  for (let i = 0; i < 2; i++) {
    await waitFor(() => expect(waiting).toHaveLength(1))
    await act(async () => { waiting.shift()!(); await new Promise((r) => setTimeout(r)) })
    expect(within(columnOf('Partners by stage', 'Active')).getByRole('link', { name: 'Pixel Partners' })).toBeInTheDocument()
  }
  expect(calls.filter((c) => c.key === 'POST /api/orgs/11/move').map((c) => c.body))
    .toMatchObject([{ status: 'in_talks', updated_at: AT }, { status: 'active', updated_at: `${AT}+` }])
})

test('Board: a card lands where it is dropped in its own stage, on both boards, and a failure puts it back', async () => {
  layOut()
  for (const kind of ['partner', 'referrer'] as const) {
    const [title, tab] = kind === 'partner' ? ['Partners by stage', 'Partners'] : ['Referrers by stage', 'Referrers']
    const [one, two] = ['One', 'Two'].map((name, i) => org({ id: 31 + i, name, slug: name.toLowerCase(), kind, status: 'identified' }))
    let ok = true
    const calls = stubFetch({
      ...routes,
      [`GET /api/orgs?kind=${kind}&sort=board`]: () => [one, two],
      'POST /api/orgs/31/move': () => (ok ? one : new Response(JSON.stringify({ detail: 'Server on fire' }), { status: 500 })),
    })
    localStorage.setItem('binder.partners.layout', 'board')
    const page = inLayout(`/partners/${kind}s`)
    const body = () => columnOf(title!, 'Identified').querySelector('[data-slot=board-column-body]') as HTMLElement
    const names = () => [...body().querySelectorAll('[data-org-open]')].map((el) => el.textContent)
    const drop = async (y: number) => {
      fireEvent.dragStart(screen.getByRole('link', { name: 'One' }).closest('[data-board-item]')!, { dataTransfer: dt() })
      send('drop', body(), y)
      await act(async () => { await new Promise((r) => setTimeout(r)) })
    }
    await screen.findByRole('link', { name: 'One' })
    expect(screen.getByRole('radio', { name: tab })).toBeChecked()
    await drop(450)
    expect(names()).toEqual(['Two', 'One'])
    expect(calls.find((c) => c.key === 'POST /api/orgs/31/move')!.body).toEqual({ status: 'identified', updated_at: AT, before: null, after: 32 })
    ok = false
    await drop(105)
    expect(await screen.findByRole('alert')).toHaveTextContent('Server on fire')
    expect(names()).toEqual(['Two', 'One'])
    page.unmount()
  }
})

test('Board: a failed move puts the card back and says why', async () => {
  await openBoards({ 'POST /api/orgs/11/move': () => new Response(JSON.stringify({ detail: 'Server on fire' }), { status: 500 }) })
  drag('Pixel Partners', 'Partners by stage', 'In talks')
  expect(await screen.findByRole('alert')).toHaveTextContent('Server on fire')
  expect(within(columnOf('Partners by stage', 'Identified')).getByRole('link', { name: 'Pixel Partners' })).toBeInTheDocument()
})

test('Board: a column\'s add button saves the kind and the stage', async () => {
  const user = userEvent.setup()
  const made = org({ id: 15, name: 'Zed', slug: 'zed', kind: 'referrer', status: 'identified' })
  const calls = await openBoards({
    ...detail(made), 'POST /api/orgs': () => ({ ...made, status: 'active' }),
  })
  await user.click(screen.getByRole('radio', { name: 'Referrers' }))
  await user.click(within(board('Referrers by stage')).getByRole('button', { name: 'Add referrer to Active' }))
  const form = within(screen.getByRole('dialog'))
  await user.type(form.getByLabelText(/^Name/), 'Zed')
  await user.click(form.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/orgs')).toBe(true))
  // One request carries the kind and the stage; there is no second save.
  expect(calls.find((c) => c.key === 'POST /api/orgs')!.body).toMatchObject({ name: 'Zed', kind: 'referrer', status: 'active' })
  expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
})

test('an ?org= link opens the drawer, and a refile to lead takes the record off the page', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, ...detail(pixel), 'PATCH /api/orgs/11': () => ({ ...pixel, kind: 'lead', status: 'lead' }) })
  renderApp(<PartnersPage />, '/partners?org=pixel')
  const drawer = within(await screen.findByRole('dialog', { name: 'Pixel Partners' }))
  await user.click(await drawer.findByRole('button', { name: 'Edit' }))
  await user.click(screen.getByRole('radio', { name: 'Lead' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(within(table('Partners by stage')).queryByRole('link', { name: 'Pixel Partners', hidden: true })).toBeNull())
})
