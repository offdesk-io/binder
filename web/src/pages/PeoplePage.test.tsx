import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, expect, test } from 'vitest'
import { AT, keyPerson, org, thanks } from '../test/fixtures'
import { Layout } from '../app/Layout'
import { ViewRoute } from '../app/ViewRoute'
import { PEOPLE_VIEW } from '../lib/views'
import { renderApp, stubFetch } from '../test/render'
import { PeoplePage } from './PeoplePage'

afterEach(() => localStorage.clear())

const a = org({ id: 1, name: 'Acme', slug: 'acme', status: 'lead', owner_email: 'rui@example.com' })
const rita = org({ id: 14, name: 'Rita Example', slug: 'rita', kind: 'referrer', status: 'active', owner_email: 'ana@example.com' })
const marta = keyPerson({ id: 8, name: 'Marta Example', role: 'Head of ops', org_name: 'Acme', org_slug: 'acme' })
const ritaPerson = keyPerson({
  id: 9, org_id: 14, name: 'Rita Example', connector: false, org_name: 'Rita Example', org_slug: 'rita',
  referrer: { id: 14, slug: 'rita', name: 'Rita Example', status: 'active' },
})
const THIS_YEAR = new Date().getFullYear()
const peopleRoutes = {
  'GET /api/orgs?kind=lead': () => [a],
  'GET /api/orgs': () => [a, rita],
  'GET /api/people': () => [marta, ritaPerson],
  [`GET /api/thanks?year=${THIS_YEAR}`]: () => [{ person: marta, thanks: null }],
  [`GET /api/thanks?year=${THIS_YEAR - 1}`]: () => [{ person: marta, thanks: thanks({ contact_id: 8, year: THIS_YEAR - 1, sent_on: `${THIS_YEAR - 1}-12-20` }) }],
}

test('People lists the key people, and the view switch reads People and Thanks', async () => {
  const calls = stubFetch(peopleRoutes)
  renderApp(<PeoplePage />, '/people')
  expect(await screen.findByRole('link', { name: 'Marta Example' })).toHaveAttribute('href', '/c/8')
  expect(screen.getByRole('table', { name: 'Key people' })).toBeInTheDocument()
  const view = within(screen.getByRole('radiogroup', { name: 'View' }))
  expect(view.getAllByRole('radio').map((r) => r.textContent)).toEqual(['People', 'Thanks'])
  expect(view.getByRole('radio', { name: 'People' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Handled by' })).toBeEnabled()
  expect(screen.getByRole('button', { name: '+ Add new' })).toBeEnabled()
  expect(calls.map((c) => c.key)).not.toContain('GET /api/orgs?kind=people')
})

test('the People filter box narrows by name, role or organisation', async () => {
  const user = userEvent.setup()
  stubFetch(peopleRoutes)
  renderApp(<PeoplePage />, '/people')
  await screen.findByRole('link', { name: 'Marta Example' })
  await user.type(screen.getByRole('searchbox', { name: 'Filter people' }), 'ops')
  expect(screen.queryByRole('link', { name: 'Rita Example' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Marta Example' })).toBeInTheDocument()
})

test('Handled by filters people by the owner of their organisation, and the choice is remembered', async () => {
  const user = userEvent.setup()
  stubFetch(peopleRoutes)
  const first = renderApp(<PeoplePage />, '/people')
  await screen.findByRole('link', { name: 'Marta Example' })
  await user.click(screen.getByRole('button', { name: 'Handled by' }))
  await user.click(screen.getByRole('menuitemradio', { name: 'Me' }))
  expect(screen.queryByRole('link', { name: 'Marta Example' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Rita Example' })).toBeInTheDocument()
  expect(localStorage.getItem('binder.owner')).toBe('ana@example.com')
  // Another page of the same device opens on the same choice.
  first.unmount()
  renderApp(<PeoplePage />, '/people')
  expect(await screen.findByRole('link', { name: 'Rita Example' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Marta Example' })).toBeNull()
})

test('with an owner chosen and the organisations failing, People shows the error rather than loading forever', async () => {
  const { 'GET /api/orgs': _orgs, ...withoutOrgs } = peopleRoutes
  stubFetch(withoutOrgs)
  renderApp(<PeoplePage />, '/people?owner=ana%40example.com')
  expect(await screen.findByRole('alert')).toHaveTextContent('No stub for GET /api/orgs')
})

test('Thanks shows this year, offers the two before, and the choice of view is remembered', async () => {
  const user = userEvent.setup()
  const calls = stubFetch(peopleRoutes)
  const first = renderApp(<PeoplePage />, '/people')
  await screen.findByRole('link', { name: 'Marta Example' })
  await user.click(screen.getByRole('radio', { name: 'Thanks' }))
  expect(await screen.findByText('0 of 1 sent')).toBeInTheDocument()
  expect(screen.getByRole('searchbox', { name: 'Filter people' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Year' }))
  expect(screen.getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(
    [String(THIS_YEAR), String(THIS_YEAR - 1), String(THIS_YEAR - 2)])
  await user.click(screen.getByRole('menuitemradio', { name: String(THIS_YEAR - 1) }))
  expect(await screen.findByText('1 of 1 sent')).toBeInTheDocument()
  expect(calls.map((c) => c.key)).toContain(`GET /api/thanks?year=${THIS_YEAR - 1}`)
  expect(localStorage.getItem('binder.people.view')).toBe('thanks')
  first.unmount()
  renderApp(<PeoplePage />, '/people')
  expect(await screen.findByText('0 of 1 sent')).toBeInTheDocument()
  expect(localStorage.getItem('binder.pipeline.view')).toBeNull()
})

test('+ Add new opens the New form on a referrer, and the new one opens in the drawer and joins the list', async () => {
  const user = userEvent.setup()
  const made = org({ id: 15, name: 'Zed', slug: 'zed', kind: 'referrer', status: 'identified' })
  const zed = keyPerson({ id: 20, name: 'Zed', org_name: 'Zed', org_slug: 'zed', referrer: { id: 15, slug: 'zed', name: 'Zed', status: 'identified' } })
  let posted = false
  const calls = stubFetch({
    ...peopleRoutes,
    'GET /api/people': () => (posted ? [marta, ritaPerson, zed] : [marta, ritaPerson]),
    'GET /api/orgs?kind=partner&sort=name': () => [],
    'GET /api/orgs?kind=referrer&sort=name': () => [],
    'POST /api/orgs': () => ((posted = true), made),
    'GET /api/orgs/by-slug/zed': () => made,
    'GET /api/orgs/15/contacts': () => [],
    'GET /api/orgs/15/timeline': () => [],
    'GET /api/orgs/15/research': () => [],
    'GET /api/orgs/15/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
  })
  renderApp(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/people/:view?" element={<ViewRoute choice={PEOPLE_VIEW}><PeoplePage /></ViewRoute>} />
      </Route>
    </Routes>,
    '/people',
  )
  await screen.findByRole('link', { name: 'Marta Example' })
  await user.click(screen.getByRole('button', { name: '+ Add new' }))
  const form = within(screen.getByRole('dialog'))
  expect(form.getByRole('radio', { name: 'Person' })).toHaveAttribute('aria-checked', 'true')
  await user.type(form.getByLabelText(/^Name/), 'Zed')
  await user.click(form.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('dialog', { name: 'Zed' })).toBeInTheDocument()
  expect(calls.find((c) => c.key === 'POST /api/orgs')!.body).toMatchObject({ kind: 'referrer' })
  expect(await screen.findByRole('link', { name: 'Zed', hidden: true })).toHaveAttribute('href', '/c/20')
})
