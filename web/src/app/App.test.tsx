import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation, useNavigate } from 'react-router-dom'
import { afterEach, expect, test } from 'vitest'
import { renderApp, SESSION, stubFetch } from '../test/render'
import { App } from './App'
import { AT, org } from '../test/fixtures'

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

const acme = org({ id: 1, name: 'Acme', slug: 'acme', kind: 'lead', status: 'lead' })
const routes = {
  'GET /api/meta': () => SESSION.meta,
  'GET /api/whoami': () => SESSION.me,
  'GET /api/orgs?kind=client&sort=name': () => [org({ id: 2, name: 'Bolt', slug: 'bolt', kind: 'client', status: 'active' })],
  'GET /api/orgs?kind=lead&sort=board': () => [acme],
  'GET /api/orgs?kind=client&won=true': () => [],
  'GET /api/orgs?kind=partner&sort=board': () => [],
  'GET /api/orgs?kind=referrer&sort=board': () => [org({ id: 3, name: 'Rita', slug: 'rita', kind: 'referrer', status: 'identified' })],
  'GET /api/orgs/by-slug/acme': () => acme,
  'GET /api/orgs/1/contacts': () => [],
  'GET /api/orgs/1/timeline': () => [],
  'GET /api/orgs/1/research': () => [],
  'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
  'GET /api/orgs/by-slug/gone': () => new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 }),
}

function Where() {
  const l = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <p>at {l.pathname + l.search}</p>
      <button onClick={() => navigate(-1)}>back</button>
      <button onClick={() => navigate(1)}>forward</button>
    </>
  )
}

const app = (path: string) => renderApp(<><App /><Where /></>, path)

test('the old List address redirects to Clients', async () => {
  stubFetch(routes)
  renderApp(<App />, '/list')
  expect(await screen.findByRole('link', { name: 'Bolt' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Clients' })).toHaveAttribute('aria-current', 'page')
})

test('the old Pipeline address redirects to Leads, carrying its query, on the remembered view', async () => {
  localStorage.setItem('binder.leads.view', 'board')
  stubFetch(routes)
  app('/pipeline?owner=ana%40example.com')
  expect(await screen.findByText('at /leads/board?owner=ana%40example.com')).toBeInTheDocument()
  expect(await screen.findByRole('radio', { name: 'Board' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('link', { name: 'Leads' })).toHaveAttribute('aria-current', 'page')
})

test('a pasted link opens the same view: page, view, filters and drawer', async () => {
  stubFetch(routes)
  app('/partners/referrers?view=board&q=rit&org=acme')
  expect(await screen.findByRole('dialog', { name: 'Acme' })).toBeInTheDocument()
  // The page sits behind the drawer, which hides it from the accessibility tree while open.
  expect(screen.getByRole('radio', { name: 'Referrers', hidden: true })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Board', hidden: true })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('searchbox', { name: 'Filter referrers', hidden: true })).toHaveValue('rit')
})

test('Back and Forward walk through the view and the drawer', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  app('/leads')
  expect(await screen.findByText('at /leads/board')).toBeInTheDocument()
  await user.click(await screen.findByRole('link', { name: 'Acme' }))
  expect(await screen.findByRole('dialog', { name: 'Acme' })).toBeInTheDocument()
  expect(screen.getByText('at /leads/board?org=acme')).toBeInTheDocument()
  // The browser's Back, pressed while the drawer covers the page. It hides the helper button itself, so it has no name.
  act(() => screen.getByText('back', { selector: 'button' }).click())
  expect(screen.getByText('at /leads/board')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'List' }))
  expect(screen.getByText('at /leads/list')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(screen.getByText('at /leads/board')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Board' })).toHaveAttribute('aria-checked', 'true')
  await user.click(screen.getByRole('button', { name: 'forward' }))
  expect(screen.getByText('at /leads/list')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true')
})

test('People and Thanks each have their own address', async () => {
  stubFetch({ ...routes, 'GET /api/people': () => [] })
  app('/people/thanks')
  expect(await screen.findByRole('radio', { name: 'Thanks' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByText('at /people/thanks')).toBeInTheDocument()
})

test('a fresh open of the Overview goes back to the last page seen, once per session', async () => {
  stubFetch(routes)
  localStorage.setItem('binder.lastPage', '/clients?status=active')
  const first = app('/')
  expect(await screen.findByText('at /clients?status=active')).toBeInTheDocument()
  first.unmount()
  app('/')
  expect(await screen.findByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByText('at /')).toBeInTheDocument()
})

test('the Overview tab still reaches the Overview', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  localStorage.setItem('binder.lastPage', '/clients')
  app('/')
  expect(await screen.findByText('at /clients')).toBeInTheDocument()
  await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Overview' }))
  expect(screen.getByText('at /')).toBeInTheDocument()
  expect(localStorage.getItem('binder.lastPage')).toBe('/')
})

test('a remembered record that is gone leaves the Overview where it is', async () => {
  stubFetch(routes)
  localStorage.setItem('binder.lastPage', '/o/gone')
  app('/')
  expect(await screen.findByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByText('at /')).toBeInTheDocument()
})

test('a remembered record that is still there opens', async () => {
  stubFetch(routes)
  localStorage.setItem('binder.lastPage', '/leads/list?org=acme')
  app('/')
  expect(await screen.findByRole('dialog', { name: 'Acme' })).toBeInTheDocument()
})

test.each([
  ['/leads/list', '/leads/board'],
  ['/leads/list?owner=none', '/leads/board?owner=none'],
  ['/partners/partners?view=list', '/partners/partners?view=board'],
])('a last page that names the list only as the old default comes back as the board: %s', async (last, shown) => {
  stubFetch(routes)
  localStorage.setItem('binder.lastPage', last)
  app('/')
  expect(await screen.findByText(`at ${shown}`)).toBeInTheDocument()
})

test.each([
  ['binder.leads.view', '/leads/list'],
  ['binder.partners.layout', '/partners/partners?view=list'],
])('a last page on a list chosen since comes back as the list (%s)', async (key, last) => {
  stubFetch(routes)
  localStorage.setItem(key, 'list')
  localStorage.setItem('binder.lastPage', last)
  app('/')
  expect(await screen.findByText(`at ${last}`)).toBeInTheDocument()
})

test('an Overview link with a query of its own is not redirected', async () => {
  stubFetch(routes)
  localStorage.setItem('binder.lastPage', '/clients')
  app('/?from=shell')
  expect(await screen.findByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
})
