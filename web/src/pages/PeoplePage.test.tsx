import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test } from 'vitest'
import { keyPerson, org, thanks } from '../test/fixtures'
import { renderApp, stubFetch } from '../test/render'
import { PeoplePage } from './PeoplePage'

afterEach(() => localStorage.clear())

const a = org({ id: 1, name: 'Acme', slug: 'acme', status: 'lead' })
const marta = keyPerson({ id: 8, name: 'Marta Example', role: 'Head of ops', org_name: 'Acme', org_slug: 'acme' })
const ritaPerson = keyPerson({
  id: 9, name: 'Rita Example', connector: false, org_name: 'Rita Example', org_slug: 'rita',
  referrer: { id: 14, slug: 'rita', name: 'Rita Example', status: 'active' },
})
const THIS_YEAR = new Date().getFullYear()
const peopleRoutes = {
  'GET /api/orgs?kind=lead': () => [a],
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
  expect(screen.queryByRole('button', { name: 'Handled by' })).toBeNull()
  expect(screen.queryByRole('button', { name: '+ Add organisation' })).toBeNull()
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

test('Thanks shows this year, offers the two before, and the choice of view is remembered', async () => {
  const user = userEvent.setup()
  const calls = stubFetch(peopleRoutes)
  const first = renderApp(<PeoplePage />, '/people')
  await screen.findByRole('link', { name: 'Marta Example' })
  await user.click(screen.getByRole('radio', { name: 'Thanks' }))
  expect(await screen.findByText('0 of 1 sent')).toBeInTheDocument()
  expect(screen.queryByRole('searchbox', { name: 'Filter people' })).toBeNull()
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
