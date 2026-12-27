import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Layout } from '../app/Layout'
import { AT, org } from '../test/fixtures'
import { renderApp, stubFetch } from '../test/render'
import { PipelinePage } from './PipelinePage'

/** A cell's text without the owner's avatar, whose initials sit before the name. */
const textBesideAvatar = (cell: HTMLElement) => {
  const copy = cell.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[data-slot=avatar]').forEach((a) => a.remove())
  return copy.textContent
}

const a = org({ id: 1, name: 'Acme', slug: 'acme', status: 'lead', value_estimate: 12000 })
const b = org({ id: 2, name: 'Bolt', slug: 'bolt', status: 'contacted' })
const z = org({ id: 4, name: 'Zinc', slug: 'zinc', status: 'lead', value_estimate: 500 })
const gone = org({ id: 5, name: 'Gone', slug: 'gone', status: 'lost' })

const routes = {
  'GET /api/orgs?kind=lead': () => [a, b, z, gone],
  'GET /api/orgs?kind=client&won=true': () => [],
  'GET /api/orgs/by-slug/acme': () => a,
  'GET /api/orgs/1/contacts': () => [],
  'GET /api/orgs/1/timeline': () => [],
  'GET /api/orgs/1/research': () => [],
  'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
}

// The board is the default, so most tests here, which are about the list, start with the list chosen.
beforeEach(() => localStorage.setItem('binder.leads.view', 'list'))
afterEach(() => localStorage.clear())

/** The Pipeline inside the app shell, as Add new needs. */
function inLayout(path = '/leads/list') {
  return renderApp(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/leads/:view?" element={<PipelinePage />} />
      </Route>
    </Routes>,
    path,
  )
}

const cobalt = org({ id: 3, name: 'Cobalt', slug: 'cobalt', status: 'lead', owner_email: 'rui@example.com' })
const cobaltRoutes = {
  'POST /api/orgs': () => cobalt,
  'GET /api/orgs/by-slug/cobalt': () => cobalt,
  'GET /api/orgs/3/contacts': () => [],
  'GET /api/orgs/3/timeline': () => [],
  'GET /api/orgs/3/research': () => [],
  'GET /api/orgs/3/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
}

const phone = () =>
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }))

/** A stage's row group, found from its heading's fold button. */
function stage(name: RegExp) {
  return screen.getByRole('button', { name, hidden: true }).closest('tbody')!
}

test('stages appear in pipeline order with their count and total, and Won comes last', async () => {
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  const heads = screen.getAllByRole('rowheader').map((h) => h.querySelector('[data-slot="stage-name"]')?.textContent)
  expect(heads).toEqual(['Lead', 'Contacted', 'In conversation', 'Proposal sent', 'Lost', 'Parked', 'Dropped', 'Won'])
  const lead = screen.getByRole('button', { name: /^Lead/ })
  expect(lead).toHaveAccessibleName(expect.stringContaining('2 organisations, €12.5k'))
  expect(lead).toHaveTextContent('2 · €12.5k')
  expect(within(stage(/^Contacted/)).getByRole('link', { name: 'Bolt' })).toBeInTheDocument()
})

test('Lost and Parked start folded', async () => {
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('button', { name: /^Lost/ })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('button', { name: /^Parked/ })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('button', { name: /^Lead/ })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.queryByRole('link', { name: 'Gone' })).toBeNull()
})

test('a heading folds and unfolds its stage, and the choice is remembered', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  const first = renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  await user.click(screen.getByRole('button', { name: /^Lead/ }))
  expect(screen.queryByRole('link', { name: 'Acme' })).toBeNull()
  expect(localStorage.getItem('binder.pipeline.fold.lead')).toBe('closed')
  await user.click(screen.getByRole('button', { name: /^Lost/ }))
  expect(screen.getByRole('link', { name: 'Gone' })).toBeInTheDocument()
  first.unmount()

  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Gone' })
  expect(screen.getByRole('button', { name: /^Lead/ })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('link', { name: 'Acme' })).toBeNull()
})

test('a remembered open overrides a stage that starts folded', async () => {
  localStorage.setItem('binder.pipeline.fold.parked', 'open')
  stubFetch({ ...routes, 'GET /api/orgs?kind=lead': () => [org({ id: 6, name: 'Paused Co', slug: 'paused', status: 'parked' })] })
  renderApp(<PipelinePage />)
  expect(await screen.findByRole('link', { name: 'Paused Co' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Parked/ })).toHaveAttribute('aria-expanded', 'true')
})

test('a heading counts only the rows the filters leave', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('button', { name: /^Lead/ })).toHaveAccessibleName(expect.stringContaining('2 organisations'))
  await user.type(screen.getByRole('searchbox', { name: 'Filter organisations' }), 'zin')
  expect(screen.getByRole('button', { name: /^Lead/ })).toHaveAccessibleName(expect.stringContaining('1 organisation, €500'))
})

test('while the filter box has text every stage shows, and the folds are kept for later', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  const box = screen.getByRole('searchbox', { name: 'Filter organisations' })
  await user.type(box, 'gon')
  expect(screen.getByRole('link', { name: 'Gone' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Lost/ })).toHaveAttribute('aria-expanded', 'true')
  expect(localStorage.getItem('binder.pipeline.fold.lost')).toBeNull()
  await user.clear(box)
  expect(screen.queryByRole('link', { name: 'Gone' })).toBeNull()
  expect(screen.getByRole('button', { name: /^Lost/ })).toHaveAttribute('aria-expanded', 'false')
})

test('rows within a stage run by due date, overdue first, then undated by name', async () => {
  const rows = [
    org({ id: 11, name: 'Later', slug: 'later', next_step_due: '2099-01-01' }),
    org({ id: 12, name: 'beta', slug: 'beta' }),
    org({ id: 13, name: 'Overdue', slug: 'overdue', next_step_due: '2020-01-01' }),
    org({ id: 14, name: 'Alpha', slug: 'alpha' }),
    org({ id: 15, name: 'Earlier name', slug: 'earlier-name', next_step_due: '2099-01-01' }),
  ]
  stubFetch({ ...routes, 'GET /api/orgs?kind=lead': () => rows })
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Alpha' })
  const names = within(stage(/^Lead/)).getAllByRole('link').map((l) => l.textContent)
  // Two on the same day go by name.
  expect(names).toEqual(['Overdue', 'Earlier name', 'Later', 'Alpha', 'beta'])
})

test('a row shows sector, the summary\'s first line, value, owner and last contact', async () => {
  const full = org({
    id: 1, name: 'Acme', slug: 'acme', sector: 'retail_ecommerce', summary: 'Sells kilns\n\nMet at a fair', next_step: 'Send the proposal', next_step_due: '2099-01-01',
    value_estimate: 12000, owner_email: 'rui@example.com', last_contact: null,
  })
  stubFetch({ ...routes, 'GET /api/orgs?kind=lead': () => [full] })
  renderApp(<PipelinePage />)
  const row = (await screen.findByRole('link', { name: 'Acme' })).closest('tr')!
  const cells = within(row).getAllByRole('cell').map(textBesideAvatar)
  expect(cells[1]).toBe('Retail and e-commerce')
  expect(cells[2]).toBe('Sells kilns')
  expect(cells[3]).toBe('€12,000')
  expect(cells[4]).toBe('Rui')
  expect(within(row).getAllByRole('cell')[4].querySelector('[data-slot=avatar]')).toHaveTextContent('R')
  expect(cells[5]).toBe('never')
  expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Name', 'Sector', 'Summary', 'Value', 'Handled by', 'Last contact'])
})

test('the pipeline has a visually hidden title', async () => {
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('heading', { level: 1 })).toHaveClass('sr-only')
})

test('the phone pipeline has a visually hidden title too', async () => {
  phone()
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('heading', { level: 1 })).toHaveClass('sr-only')
})

test('rows carry no status picker', async () => {
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.queryByRole('button', { name: /Status/ })).toBeNull()
})

test('clicking a name opens it in the drawer, and a move there takes the row to its new stage', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, 'PATCH /api/orgs/1': () => org({ ...a, status: 'contacted' }) })
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  const drawer = await screen.findByRole('dialog', { name: 'Acme' })
  await user.selectOptions(within(drawer).getByRole('combobox', { name: 'Status' }), 'Contacted')
  await waitFor(() =>
    expect(within(stage(/^Contacted/)).getByRole('link', { name: 'Acme', hidden: true })).toBeInTheDocument(),
  )
  expect(within(stage(/^Lead/)).queryByRole('link', { name: 'Acme', hidden: true })).toBeNull()
})

test('Won from the drawer says it became a client and moves it to the Won group', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, 'PATCH /api/orgs/1': () => org({ ...a, kind: 'client', status: 'active', won_at: AT }) })
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  await user.selectOptions(within(await screen.findByRole('dialog')).getByRole('combobox', { name: 'Status' }), 'Won')
  expect(await screen.findByText('Acme is now a client.')).toBeInTheDocument()
  await waitFor(() => expect(within(stage(/^Lead/)).queryByRole('link', { name: 'Acme', hidden: true })).toBeNull())
  expect(within(stage(/^Won/)).getByRole('link', { name: 'Acme', hidden: true })).toBeInTheDocument()
})

test('after Won, a later save of the same client does not announce it again', async () => {
  const user = userEvent.setup()
  const won = org({ ...a, kind: 'client', status: 'active' })
  stubFetch({
    ...routes,
    'PATCH /api/orgs/1': (body) => ((body as { status?: string }).status ? won : org({ ...won, location: 'Leeds', updated_at: '2026-11-11T12:00:00.000000+00:00' })),
  })
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  await user.selectOptions(within(await screen.findByRole('dialog')).getByRole('combobox', { name: 'Status' }), 'Won')
  expect(await screen.findByText('Acme is now a client.')).toBeInTheDocument()
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Edit' }))
  await user.type(screen.getByLabelText('Location'), 'Leeds')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByText('Acme is now a client.')).toBeNull())
})

test('a client opened by its link and edited in the drawer shows no notice', async () => {
  const user = userEvent.setup()
  const client = org({ id: 1, slug: 'acme', name: 'Acme', kind: 'client', status: 'active' })
  const calls = stubFetch({
    ...routes,
    // A client is not on the Pipeline.
    'GET /api/orgs?kind=lead': () => [b],
    'GET /api/orgs/by-slug/acme': () => client,
    'PATCH /api/orgs/1': () => org({ ...client, location: 'Leeds', updated_at: '2026-11-11T12:00:00.000000+00:00' }),
  })
  renderApp(<PipelinePage />, '/leads/list?org=acme')
  const drawer = await screen.findByRole('dialog', { name: 'Acme' })
  await user.click(within(drawer).getByRole('button', { name: 'Edit' }))
  await user.type(screen.getByLabelText('Location'), 'Leeds')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.some((c) => c.key === 'PATCH /api/orgs/1')).toBe(true))
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Acme' })).toBeInTheDocument())
  expect(screen.queryByText(/is now a client/)).toBeNull()
})

test('on a phone, rows are two-line items under the same stages, with no stage switcher', async () => {
  phone()
  const full = org({ ...a, sector: 'Retail', summary: 'Sells kilns', next_step: 'Send the proposal', owner_email: 'rui@example.com' })
  stubFetch({ ...routes, 'GET /api/orgs?kind=lead': () => [full, b] })
  renderApp(<PipelinePage />)
  const row = (await screen.findByRole('link', { name: 'Acme' })).closest('tr')!
  const cells = within(row).getAllByRole('cell')
  expect(cells).toHaveLength(1)
  expect(cells[0].children).toHaveLength(2)
  expect(cells[0].children[0]).toHaveTextContent('Acme')
  // The sector sits with the figures on the second line, so it never runs into the name.
  expect(Array.from(cells[0].children[1].children).map((c) => c.textContent)).toEqual(['Sells kilns', 'Retail', '€12,000', 'Rui'])
  expect(screen.queryAllByRole('columnheader')).toHaveLength(0)
  expect(screen.getByRole('button', { name: /^Lead/ })).toBeInTheDocument()
  expect(screen.queryByRole('radiogroup', { name: 'Stage' })).toBeNull()
})

test('on a phone, a row also opens in the drawer', async () => {
  phone()
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  expect(await screen.findByRole('dialog', { name: 'Acme' })).toBeInTheDocument()
})

test('the owner dropdown narrows the rows', async () => {
  const user = userEvent.setup()
  const c = org({ id: 3, name: 'Cobalt', slug: 'cobalt', status: 'lead', owner_email: 'rui@example.com' })
  stubFetch({ ...routes, 'GET /api/orgs?kind=lead': () => [a, b, c] })
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('button', { name: 'Handled by' }))
  await user.click(screen.getByRole('menuitemradio', { name: 'Me' }))
  expect(screen.queryByRole('link', { name: 'Cobalt' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Acme' })).toBeInTheDocument()
})

test('the filter box narrows the rows, and says so when nothing is left', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PipelinePage />)
  const box = await screen.findByRole('searchbox', { name: 'Filter organisations' })
  await user.type(box, 'bol')
  expect(screen.queryByRole('link', { name: 'Acme' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Bolt' })).toBeInTheDocument()
  await user.type(box, 'zzz')
  expect(screen.getByText('Nothing matches these filters.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).toBeNull()
})

test('Add new saves a lead, opens it in the drawer and shows its row under Lead', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, ...cobaltRoutes })
  inLayout('/leads/list?owner=ana%40example.com')
  await user.type(await screen.findByRole('searchbox', { name: 'Filter organisations' }), 'zzz')
  await user.click(screen.getByRole('button', { name: 'Add new' }))
  await user.type(screen.getByLabelText(/^Name/), 'Cobalt')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('dialog', { name: 'Cobalt' })).toBeInTheDocument()
  // The filters that would hide it are cleared, so its row is in the list behind the drawer.
  expect(screen.getByRole('searchbox', { name: 'Filter organisations', hidden: true })).toHaveValue('')
  expect(within(stage(/^Lead/)).getByRole('link', { name: 'Cobalt', hidden: true })).toBeInTheDocument()
})

test('Add new shows the new lead under Lead, and closing the drawer focuses its row', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, ...cobaltRoutes })
  inLayout()
  await screen.findByRole('link', { name: 'Acme' })
  await user.click(screen.getByRole('button', { name: 'Add new' }))
  await user.type(screen.getByLabelText(/^Name/), 'Cobalt')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  const drawer = await screen.findByRole('dialog', { name: 'Cobalt' })
  expect(within(stage(/^Lead/)).getByRole('link', { name: 'Cobalt', hidden: true })).toBeInTheDocument()
  await user.click(within(drawer).getByRole('button', { name: /close/i }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('link', { name: 'Cobalt' })).toHaveFocus()
})

test('closing the drawer returns focus to the row that opened it', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  const drawer = await screen.findByRole('dialog', { name: 'Acme' })
  await user.click(within(drawer).getByRole('button', { name: /close/i }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('link', { name: 'Acme' })).toHaveFocus()
})

test('moving a row to a folded stage and closing the drawer focuses that stage heading', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, 'PATCH /api/orgs/1': () => org({ ...a, status: 'lost' }) })
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  const drawer = await screen.findByRole('dialog', { name: 'Acme' })
  await user.selectOptions(within(drawer).getByRole('combobox', { name: 'Status' }), 'Lost')
  await waitFor(() => expect(screen.getByRole('button', { name: /^Lost.*2 organisations/, hidden: true })).toBeInTheDocument())
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /close/i }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('button', { name: /^Lost/ })).toHaveFocus()
})

test('the fold buttons stay enabled while filtering, say so, and do nothing', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await user.type(await screen.findByRole('searchbox', { name: 'Filter organisations' }), 'a')
  const lead = screen.getByRole('button', { name: /^Lead/ })
  expect(lead).toBeEnabled()
  expect(lead).toHaveAttribute('aria-disabled', 'true')
  expect(lead).toHaveAccessibleName(expect.stringContaining('(showing all while filtering)'))
  await user.click(lead)
  expect(lead).toHaveAttribute('aria-expanded', 'true')
  expect(localStorage.getItem('binder.pipeline.fold.lead')).toBeNull()
})

test('an empty Pipeline says there are no leads, whatever the owner filter does not hide', async () => {
  stubFetch({ ...routes, 'GET /api/orgs?kind=lead': () => [] })
  renderApp(<PipelinePage />)
  expect(await screen.findByText('No leads yet.')).toBeInTheDocument()
})

// The Columns view

const dt = () => ({ setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: '', dropEffect: '' })

async function openColumns() {
  localStorage.setItem('binder.leads.view', 'board')
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
}

/** The column a stage's heading belongs to, and its body, where drops land. */
const columnOf = (name: string) => screen.getByRole('heading', { name, level: 2 }).closest('[data-slot=board-column]') as HTMLElement
const bodyOf = (name: string) => columnOf(name).querySelector('[data-slot=board-column-body]') as HTMLElement

function drag(card: string, to: string) {
  const el = screen.getByRole('link', { name: card }).closest('[draggable="true"]') as HTMLElement
  fireEvent.dragStart(el, { dataTransfer: dt() })
  fireEvent.dragOver(bodyOf(to), { dataTransfer: dt() })
  fireEvent.drop(bodyOf(to), { dataTransfer: dt() })
}

test('the toggle starts on Board, switches to List, and the choice is remembered', async () => {
  localStorage.clear()
  const user = userEvent.setup()
  stubFetch(routes)
  const first = renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('radio', { name: 'Board' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByRole('table')).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'List' }))
  expect(screen.getByRole('table', { name: 'Leads by stage' })).toBeInTheDocument()
  expect(localStorage.getItem('binder.leads.view')).toBe('list')
  first.unmount()
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('table', { name: 'Leads by stage' })).toBeInTheDocument()
})

test('a view kept by the version that opened on the list is left unread', async () => {
  localStorage.clear()
  localStorage.setItem('binder.pipeline.view', 'list')
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('radio', { name: 'Board' })).toHaveAttribute('aria-checked', 'true')
})

test('the page works when storage is off', async () => {
  stubFetch(routes)
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('off') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('off') })
  const user = userEvent.setup()
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  await user.click(screen.getByRole('radio', { name: 'Board' }))
  expect(screen.getByRole('heading', { name: 'Contacted', level: 2 })).toBeInTheDocument()
  vi.restoreAllMocks()
})

test('Board shows one column per stage, Won last, each with its cards', async () => {
  stubFetch(routes)
  await openColumns()
  const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  expect(names).toEqual(['Lead', 'Contacted', 'In conversation', 'Proposal sent', 'Lost', 'Parked', 'Dropped', 'Won'])
  expect(within(columnOf('Lead')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(within(columnOf('Lead')).getByRole('link', { name: 'Zinc' })).toBeInTheDocument()
  expect(within(columnOf('Contacted')).getByRole('link', { name: 'Bolt' })).toBeInTheDocument()
  expect(within(columnOf('Lost')).getByRole('link', { name: 'Gone' })).toBeInTheDocument()
})

test('the filters and the drawer work in Columns', async () => {
  const user = userEvent.setup()
  stubFetch({
    ...routes,
    'GET /api/orgs/by-slug/bolt': () => b,
    'GET /api/orgs/2/contacts': () => [],
    'GET /api/orgs/2/timeline': () => [],
    'GET /api/orgs/2/research': () => [],
    'GET /api/orgs/2/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
  })
  await openColumns()
  await user.type(screen.getByRole('searchbox', { name: 'Filter organisations' }), 'bol')
  expect(screen.queryByRole('link', { name: 'Acme' })).toBeNull()
  await user.click(screen.getByRole('link', { name: 'Bolt' }))
  expect(await screen.findByRole('dialog', { name: 'Bolt' })).toBeInTheDocument()
})

test('dropping a card on another stage saves only the status and updated_at, and moves the card', async () => {
  const calls = stubFetch({ ...routes, 'PATCH /api/orgs/1': () => ({ ...a, status: 'contacted', updated_at: '2026-11-11T09:00:00.000000+00:00' }) })
  await openColumns()
  drag('Acme', 'Contacted')
  await waitFor(() => expect(within(columnOf('Contacted')).getByRole('link', { name: 'Acme' })).toBeInTheDocument())
  expect(within(columnOf('Lead')).queryByRole('link', { name: 'Acme' })).toBeNull()
  await waitFor(() => expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(1))
  expect(calls.find((c) => c.key === 'PATCH /api/orgs/1')!.body).toEqual({ status: 'contacted', updated_at: AT })
})

/** What a column shows from the top, the ghost as '*'. In its own column it stands in for the card behind it. */
const cardsIn = (stage: string) => [...bodyOf(stage).children]
  .filter((el) => !el.previousElementSibling?.hasAttribute('data-own'))
  .map((el) => (el.getAttribute('data-slot') === 'drop-ghost' ? '*' : el.querySelector('[data-org-open]')?.textContent))

test('the ghost is where the card lands, whatever its due date, its name and the stage', async () => {
  const cards = [
    org({ id: 1, name: 'Acme', slug: 'acme', status: 'lead', next_step_due: '2026-11-20' }),
    org({ id: 2, name: 'Mill', slug: 'mill', status: 'lead' }),
    org({ id: 3, name: 'zinc', slug: 'zinc', status: 'lead' }),
    org({ id: 4, name: 'Early', slug: 'early', status: 'contacted', next_step_due: '2026-11-10' }),
    org({ id: 5, name: 'Late', slug: 'late', status: 'contacted', next_step_due: '2026-11-30' }),
    org({ id: 6, name: 'Bolt', slug: 'bolt', status: 'contacted' }),
    org({ id: 7, name: 'Nova', slug: 'nova', status: 'contacted' }),
    // The same date and name as Acme: of two that tie, the one just moved is first.
    org({ id: 8, name: 'Acme', slug: 'acme-2', status: 'parked', next_step_due: '2026-11-20' }),
  ]
  const before = org({ id: 9, name: 'Won before', slug: 'won-before', kind: 'client', status: 'active', won_at: '2026-11-01T09:00:00.000000+00:00' })
  const saved = (o: (typeof cards)[number]) => (body: unknown) => {
    const { status } = body as { status: string }
    const at = '2026-12-27T09:00:00.000000+00:00'
    return { ...o, updated_at: at, ...(status === 'won' ? { kind: 'client', status: 'active', won_at: at } : { status }) }
  }
  for (const [name, to, place] of [
    ['Acme', 'Contacted', 1], ['Mill', 'Contacted', 3], ['zinc', 'Contacted', 4], ['Early', 'Lead', 0], ['Late', 'Lead', 1], ['Bolt', 'Lead', 1],
    ['Acme', 'Parked', 0], ['Mill', 'In conversation', 0], ['Acme', 'Won', 0],
  ] as const) {
    const calls = stubFetch({
      'GET /api/orgs?kind=lead': () => cards,
      'GET /api/orgs?kind=client&won=true': () => [before],
      ...Object.fromEntries(cards.map((o) => [`PATCH /api/orgs/${o.id}`, saved(o)])),
    })
    localStorage.setItem('binder.leads.view', 'board')
    const page = renderApp(<PipelinePage />)
    const el = (await screen.findAllByRole('link', { name }))[0].closest('[data-board-item]') as HTMLElement
    const key = el.dataset.boardItem
    fireEvent.dragStart(el, { dataTransfer: dt() })
    fireEvent.dragOver(columnOf(to), { dataTransfer: dt() })
    expect(cardsIn(to).indexOf('*'), `${name} over ${to}`).toBe(place)
    fireEvent.drop(columnOf(to), { dataTransfer: dt() })
    const at = () => [...bodyOf(to).children].findIndex((c) => c.getAttribute('data-board-item') === key)
    expect(at(), `${name} dropped on ${to}`).toBe(place)
    await waitFor(() => expect(calls.some((c) => c.key === `PATCH /api/orgs/${key}`)).toBe(true))
    await new Promise((r) => setTimeout(r))
    expect(at(), `${name} saved in ${to}`).toBe(place)
    expect(document.querySelector('[data-slot=drop-ghost]')).toBeNull()
    page.unmount()
  }
})

test('over its own stage the ghost stands in the card\'s place, and a won card is refused elsewhere', async () => {
  const won = org({ id: 9, name: 'Won before', slug: 'won-before', kind: 'client', status: 'active', won_at: AT })
  stubFetch({ ...routes, 'GET /api/orgs?kind=client&won=true': () => [won] })
  await openColumns()
  const item = (name: string) => screen.getByRole('link', { name }).closest('[data-board-item]') as HTMLElement
  fireEvent.dragStart(item('Zinc'), { dataTransfer: dt() })
  fireEvent.dragOver(columnOf('Lead'), { dataTransfer: dt() })
  expect(cardsIn('Lead')).toEqual(['Acme', '*'])
  fireEvent.dragEnd(item('Zinc'))
  expect(cardsIn('Lead')).toEqual(['Acme', 'Zinc'])
  fireEvent.dragStart(item('Won before'), { dataTransfer: dt() })
  fireEvent.dragOver(columnOf('Lead'), { dataTransfer: dt() })
  expect(columnOf('Lead')).toHaveAttribute('data-drop', 'deny')
  expect(cardsIn('Lead')).toEqual(['Acme', 'Zinc'])
})

test('dropping a card on its own stage sends nothing', async () => {
  const calls = stubFetch(routes)
  await openColumns()
  drag('Acme', 'Lead')
  expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
  expect(within(columnOf('Lead')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
})

const inColumn = (stage: string, name: string) => within(columnOf(stage)).queryByRole('link', { name }) !== null

/** Saves that wait to be let through, one at a time. Each gives the record a later updated_at, and refuses a stale one. */
function slowSaves(start: ReturnType<typeof org>, no?: string) {
  let now = start
  const waiting: (() => void)[] = []
  const save = (body: unknown) => new Promise<unknown>((done) => {
    const { status, updated_at } = body as { status: string; updated_at: string }
    waiting.push(() => {
      if (status === no) { done(new Response(JSON.stringify({ detail: 'Server on fire' }), { status: 500 })); return }
      if (updated_at !== now.updated_at) { done(new Response(JSON.stringify({ detail: 'Changed', current: now }), { status: 409 })); return }
      now = { ...now, status, updated_at: `${now.updated_at}+` }
      done(now)
    })
  })
  const next = async () => {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0))
    await act(async () => { waiting.shift()!(); await new Promise((r) => setTimeout(r)) })
  }
  return { save, next, saved: () => now.status }
}

test('a card moved again before its save is back is saved in the last stage, not the first', async () => {
  const { save, next, saved } = slowSaves(a)
  const calls = stubFetch({ ...routes, 'PATCH /api/orgs/1': save })
  await openColumns()
  drag('Acme', 'Contacted')
  drag('Acme', 'Proposal sent')
  drag('Acme', 'In conversation')
  expect(inColumn('In conversation', 'Acme')).toBe(true)
  await next()
  expect(inColumn('In conversation', 'Acme')).toBe(true)
  await next()
  expect(inColumn('In conversation', 'Acme')).toBe(true)
  expect(saved()).toBe('in_conversation')
  expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1').map((c) => (c.body as { status: string }).status)).toEqual(['contacted', 'in_conversation'])
  expect(screen.queryByRole('alert')).toBeNull()
})

test('when the second of two quick moves fails, the card goes back to where the first left it', async () => {
  const { save, next, saved } = slowSaves(a, 'proposal_sent')
  stubFetch({ ...routes, 'PATCH /api/orgs/1': save })
  await openColumns()
  drag('Acme', 'Contacted')
  drag('Acme', 'Proposal sent')
  await next()
  await next()
  expect(await screen.findByRole('alert')).toHaveTextContent('Server on fire')
  expect(inColumn('Contacted', 'Acme')).toBe(true)
  expect(saved()).toBe('contacted')
})

test('a failed save puts the card back and shows an alert', async () => {
  stubFetch({ ...routes, 'PATCH /api/orgs/1': () => new Response(JSON.stringify({ detail: 'Server on fire' }), { status: 500 }) })
  await openColumns()
  drag('Acme', 'Contacted')
  expect(await screen.findByRole('alert')).toHaveTextContent('Server on fire')
  expect(within(columnOf('Lead')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(within(columnOf('Contacted')).queryByRole('link', { name: 'Acme' })).toBeNull()
})

test('a 409 loads the current copy into the list and says so', async () => {
  const theirs = { ...a, status: 'in_conversation', updated_at: '2026-11-12T09:00:00.000000+00:00' }
  stubFetch({
    ...routes,
    'PATCH /api/orgs/1': () => new Response(JSON.stringify({ detail: 'Changed', current: theirs }), { status: 409 }),
  })
  await openColumns()
  drag('Acme', 'Contacted')
  expect(await screen.findByRole('alert')).toHaveTextContent('Someone changed this')
  await waitFor(() => expect(within(columnOf('In conversation')).getByRole('link', { name: 'Acme' })).toBeInTheDocument())
  expect(within(columnOf('Contacted')).queryByRole('link', { name: 'Acme' })).toBeNull()
})

test('on a phone the columns still render', async () => {
  phone()
  stubFetch(routes)
  await openColumns()
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(8)
})

const failing = () => new Response(JSON.stringify({ detail: 'Server on fire' }), { status: 500 })
const openAcme = {
  'GET /api/orgs/by-slug/acme': () => a,
  'GET /api/orgs/1/contacts': () => [],
  'GET /api/orgs/1/timeline': () => [],
  'GET /api/orgs/1/research': () => [],
  'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
  'GET /api/orgs/by-slug/bolt': () => b,
  'GET /api/orgs/2/contacts': () => [],
  'GET /api/orgs/2/timeline': () => [],
  'GET /api/orgs/2/research': () => [],
  'GET /api/orgs/2/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
}

test('a failed move\'s alert goes when the view changes', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, 'PATCH /api/orgs/1': failing })
  await openColumns()
  drag('Acme', 'Contacted')
  expect(await screen.findByRole('alert')).toHaveTextContent('Server on fire')
  await user.click(screen.getByRole('radio', { name: 'List' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a failed move\'s alert goes when the drawer opens', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, ...openAcme, 'PATCH /api/orgs/1': failing })
  await openColumns()
  drag('Acme', 'Contacted')
  await screen.findByText('Server on fire')
  await user.click(screen.getByRole('link', { name: 'Bolt' }))
  await screen.findByRole('dialog')
  expect(screen.queryByText('Server on fire')).toBeNull()
})

test('a failed move keeps what the drawer saved meanwhile and puts only the status back', async () => {
  const user = userEvent.setup()
  let release: (r: Response) => void = () => {}
  let calls = 0
  stubFetch({
    ...routes,
    ...openAcme,
    'PATCH /api/orgs/1': () => {
      calls++
      if (calls === 1) return new Promise<Response>((res) => { release = res })
      return { ...a, status: 'contacted', summary: 'Call Acme', updated_at: 'later' }
    },
  })
  await openColumns()
  drag('Acme', 'Contacted')
  // The drawer saves the same record while the move is in flight (here: a status the move also targets).
  await user.click(within(columnOf('Contacted')).getByRole('link', { name: 'Acme' }))
  const dialog = await screen.findByRole('dialog', { name: 'Acme' })
  await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Status' }), 'Contacted')
  await user.click(within(dialog).getByRole('button', { name: /close/i }))
  release(failing())
  await screen.findByText('Server on fire')
  const card = within(columnOf('Lead')).getByRole('link', { name: 'Acme' }).closest('[data-slot="item-card"]') as HTMLElement
  expect(card).toHaveTextContent('Call Acme')
  expect(within(columnOf('Contacted')).queryByRole('link', { name: 'Acme' })).toBeNull()
})

test('Columns cards show no stage tag and open the drawer from anywhere on the card', async () => {
  const user = userEvent.setup()
  stubFetch({ ...routes, ...openAcme })
  await openColumns()
  const lead = columnOf('Lead')
  for (const card of Array.from(lead.querySelectorAll('[data-slot="item-card"]'))) expect(card).not.toHaveTextContent(/^Lead|\bLead$/)
  await user.click(within(lead).getAllByRole('link', { name: 'Acme' })[0].closest('[data-slot="item-card"]') as HTMLElement)
  expect(await screen.findByRole('dialog', { name: 'Acme' })).toBeInTheDocument()
})

test('a column\'s add button opens the form with that status and the page\'s kind, and saves both', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({
    ...routes,
    ...cobaltRoutes,
    'POST /api/orgs': () => ({ ...cobalt, status: 'contacted' }),
  })
  localStorage.setItem('binder.leads.view', 'board')
  inLayout('/leads')
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.queryByRole('button', { name: 'Add organisation to Won' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Add organisation to Contacted' }))
  const dialog = await screen.findByRole('dialog')
  await user.type(within(dialog).getByLabelText(/^Name/), 'Cobalt')
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/orgs')).toBe(true))
  // One request carries the kind and the stage; there is no second save.
  expect(calls.find((c) => c.key === 'POST /api/orgs')!.body).toMatchObject({ name: 'Cobalt', kind: 'lead', status: 'contacted' })
  expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
  // The new one opens in the drawer, which hides the page behind from the accessibility tree.
  await screen.findByRole('dialog', { name: 'Cobalt' })
  const column = screen.getByRole('heading', { name: 'Contacted', level: 2, hidden: true }).closest('[data-slot=board-column]') as HTMLElement
  expect(within(column).getByRole('link', { name: 'Cobalt', hidden: true })).toBeInTheDocument()
})

// Segments and the Won column

const winner = org({ id: 20, name: 'Winner', slug: 'winner', kind: 'client', status: 'active', won_at: AT, value_estimate: 3000 })
const segmentRoutes = {
  ...routes,
  'GET /api/orgs?kind=client&won=true': () => [winner],
  'GET /api/people': () => [],
}

test('the page shows Leads only, with List and Board as its view switch', async () => {
  stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull()
  expect(screen.queryByRole('radio', { name: 'People' })).toBeNull()
  expect(within(screen.getByRole('radiogroup', { name: 'View' })).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Board', 'List'])
})

test('Leads always asks for the won clients, and shows them in a Won group at the end of the list', async () => {
  const calls = stubFetch({ ...routes, 'GET /api/orgs?kind=client&won=true': () => [winner] })
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(calls.map((c) => c.key)).toContain('GET /api/orgs?kind=client&won=true')
  const heads = screen.getAllByRole('rowheader').map((h) => h.querySelector('[data-slot="stage-name"]')?.textContent)
  expect(heads[heads.length - 1]).toBe('Won')
  const won = screen.getByRole('button', { name: /^Won/ })
  expect(won).toHaveAttribute('aria-expanded', 'true')
  expect(won).toHaveTextContent('1 · €3k')
  expect(within(won.closest('tbody')!).getByRole('link', { name: 'Winner' })).toBeInTheDocument()
})

test('Board: Won is the last column, its cards open the drawer but cannot be dragged out', async () => {
  const calls = stubFetch(segmentRoutes)
  await openColumns()
  const columns = screen.getAllByRole('heading', { level: 2 })
  expect(columns[columns.length - 1]).toHaveTextContent('Won')
  expect(within(columnOf('Won')).getByRole('link', { name: 'Winner' })).toBeInTheDocument()
  // The board lifts the card, but Won takes no card out: the drop is refused and nothing is saved.
  drag('Winner', 'Lead')
  expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
  expect(within(columnOf('Won')).getByRole('link', { name: 'Winner' })).toBeInTheDocument()
  expect(within(columnOf('Lead')).getByRole('link', { name: 'Acme' }).closest('[draggable="true"]')).not.toBeNull()
})

test('Board: an empty Won column says so', async () => {
  stubFetch(routes)
  await openColumns()
  expect(within(columnOf('Won')).getByText('No clients won yet')).toBeInTheDocument()
})

test('dropping a lead on Won saves status won, and the card appears in Won as a client', async () => {
  const calls = stubFetch({
    ...segmentRoutes,
    'PATCH /api/orgs/1': () => ({ ...a, kind: 'client', status: 'active', won_at: AT, updated_at: '2026-11-11T09:00:00.000000+00:00' }),
  })
  await openColumns()
  drag('Acme', 'Won')
  await waitFor(() => expect(within(columnOf('Won')).getByRole('link', { name: 'Acme' })).toBeInTheDocument())
  expect(within(columnOf('Lead')).queryByRole('link', { name: 'Acme' })).toBeNull()
  await waitFor(() => expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(1))
  expect(calls.find((c) => c.key === 'PATCH /api/orgs/1')!.body).toEqual({ status: 'won', updated_at: AT })
})

test('a failed drop on Won puts the lead back where it was', async () => {
  stubFetch({ ...segmentRoutes, 'PATCH /api/orgs/1': () => new Response(JSON.stringify({ detail: 'Server on fire' }), { status: 500 }) })
  await openColumns()
  drag('Acme', 'Won')
  await screen.findByText('Server on fire')
  expect(within(columnOf('Lead')).getByRole('link', { name: 'Acme' })).toBeInTheDocument()
  expect(within(columnOf('Won')).queryByRole('link', { name: 'Acme' })).toBeNull()
})

test.each(['partner', 'referrer', 'people'])('a device that remembers the %s segment gets Leads', async (kind) => {
  localStorage.setItem('binder.pipeline.kind', kind)
  const calls = stubFetch(routes)
  renderApp(<PipelinePage />)
  await screen.findByRole('link', { name: 'Acme' })
  expect(screen.getByRole('table', { name: 'Leads by stage', hidden: true })).toBeInTheDocument()
  expect(calls.some((c) => c.key === `GET /api/orgs?kind=${kind}`)).toBe(false)
})

test('an old partner link on the Pipeline still opens the drawer, over the leads', async () => {
  localStorage.setItem('binder.pipeline.kind', 'partner')
  stubFetch({
    ...routes,
    'GET /api/orgs/by-slug/pixel': () => org({ id: 11, name: 'Pixel Partners', slug: 'pixel', kind: 'partner', status: 'identified' }),
    'GET /api/orgs/11/contacts': () => [],
    'GET /api/orgs/11/timeline': () => [],
    'GET /api/orgs/11/research': () => [],
    'GET /api/orgs/11/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
  })
  renderApp(<PipelinePage />, '/leads/list?org=pixel&kind=partner')
  expect(await screen.findByRole('dialog', { name: 'Pixel Partners' })).toBeInTheDocument()
  expect(screen.getByRole('table', { name: 'Leads by stage', hidden: true })).toBeInTheDocument()
})

test('a won client edited in the drawer keeps its place in the newest-won-first order', async () => {
  const user = userEvent.setup()
  const newer = org({ id: 21, name: 'Newer', slug: 'newer', kind: 'client', status: 'active', won_at: '2026-11-20T10:00:00.000000+00:00' })
  const older = org({ id: 22, name: 'Older', slug: 'older', kind: 'client', status: 'active', won_at: '2026-11-01T10:00:00.000000+00:00' })
  stubFetch({
    ...routes,
    'GET /api/orgs?kind=client&won=true': () => [newer, older],
    'GET /api/orgs/by-slug/older': () => older,
    'GET /api/orgs/22/contacts': () => [],
    'GET /api/orgs/22/timeline': () => [],
    'GET /api/orgs/22/research': () => [],
    'GET /api/orgs/22/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
    'PATCH /api/orgs/22': () => ({ ...older, sector: 'retail_ecommerce', updated_at: '2026-11-21T12:00:00.000000+00:00' }),
  })
  renderApp(<PipelinePage />)
  await user.click(await screen.findByRole('link', { name: 'Older' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Edit' }))
  await user.type(screen.getByLabelText('Location'), 'Leeds')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(within(stage(/^Won/)).getByText('Retail and e-commerce', { exact: false })).toBeInTheDocument())
  const names = within(stage(/^Won/)).getAllByRole('link', { hidden: true }).map((l) => l.textContent)
  expect(names).toEqual(['Newer', 'Older'])
})

// The Add at the foot of a board's column

async function openBoard() {
  localStorage.setItem('binder.leads.view', 'board')
  const calls = stubFetch(routes)
  inLayout('/leads')
  await screen.findByRole('link', { name: 'Acme' })
  return calls
}

test('every column but Won has its Add, an empty one too, named from its visible text and never hidden until hover', async () => {
  await openBoard()
  const adds = Array.from(document.querySelectorAll<HTMLElement>('[data-slot=column-add]'))
  const columns = document.querySelectorAll('[data-slot=board-column]')
  expect(adds).toHaveLength(columns.length - 1)
  expect(columnOf('Won').querySelector('[data-slot=column-add]')).toBeNull()
  // Nobody has been sent a proposal.
  expect(within(columnOf('Proposal sent')).queryByRole('link')).toBeNull()
  expect(within(columnOf('Proposal sent')).getByRole('button', { name: 'Add organisation to Proposal sent' })).toBeInTheDocument()
  for (const add of adds) {
    expect(add.getAttribute('aria-label')!.startsWith(add.textContent!)).toBe(true)
    expect(add.className).not.toMatch(/(^|[ :])(opacity-0|invisible|hidden)( |$)/)
  }
})

test('a folded column has no Add', async () => {
  const user = userEvent.setup()
  await openBoard()
  await user.click(screen.getByRole('button', { name: 'Collapse column Contacted' }))
  expect(screen.queryByRole('button', { name: 'Add organisation to Contacted' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Expand column Contacted' }))
  expect(screen.getByRole('button', { name: 'Add organisation to Contacted' })).toBeInTheDocument()
})

test.each([['a click', null], ['Enter', '{Enter}'], ['Space', ' ']])(
  'the column Add opens the form on %s, and closing it unsaved puts focus back', async (_how, key) => {
    const user = userEvent.setup()
    const calls = await openBoard()
    const add = screen.getByRole('button', { name: 'Add organisation to Contacted' })
    if (key === null) await user.click(add)
    else {
      add.focus()
      await user.keyboard(key)
    }
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByLabelText(/^Name/)).toHaveFocus())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(add).toHaveFocus())
    expect(calls.filter((c) => c.key.startsWith('POST') || c.key.startsWith('PATCH'))).toEqual([])
  })
