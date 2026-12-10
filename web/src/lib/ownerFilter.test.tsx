import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, expect, test } from 'vitest'
import { org } from '../test/fixtures'
import { renderApp } from '../test/render'
import { byOwner, ownerOptions, useOwnerFilter } from './ownerFilter'

afterEach(() => localStorage.clear())

const orgs = [
  org({ id: 1, owner_email: 'ana@example.com' }),
  org({ id: 2, owner_email: 'ana@example.com' }),
  org({ id: 3, owner_email: 'rui@example.com' }),
  org({ id: 4, owner_email: null }),
]

function Page() {
  const [owner, setOwner] = useOwnerFilter()
  const l = useLocation()
  return (
    <>
      <button onClick={() => setOwner('ana@example.com')}>pick ana</button>
      <button onClick={() => setOwner('none')}>pick none</button>
      <button onClick={() => setOwner('')}>pick anyone</button>
      <p>at {l.search}</p>
      <p>shown {byOwner(orgs, owner).length}</p>
    </>
  )
}

function app(path = '/leads/list') {
  renderApp(<Routes><Route path="*" element={<Page />} /></Routes>, path)
}

test('picking an owner filters and goes in the address', async () => {
  const user = userEvent.setup()
  app()
  await user.click(screen.getByRole('button', { name: 'pick ana' }))
  expect(screen.getByText('at ?owner=ana%40example.com')).toBeInTheDocument()
  expect(screen.getByText('shown 2')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'pick none' }))
  expect(screen.getByText('at ?owner=none')).toBeInTheDocument()
  expect(screen.getByText('shown 1')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'pick anyone' }))
  expect(screen.getByText('at')).toBeInTheDocument()
  expect(screen.getByText('shown 4')).toBeInTheDocument()
})

test('a filter in a shared link is applied on load', () => {
  app('/leads/list?owner=rui%40example.com')
  expect(screen.getByText('shown 1')).toBeInTheDocument()
})

test('options: Anyone, Me, other people by name, Nobody', () => {
  expect(ownerOptions(orgs, 'ana@example.com')).toEqual([
    { value: '', label: 'Anyone' },
    { value: 'ana@example.com', label: 'Me' },
    { value: 'rui@example.com', label: 'rui' },
    { value: 'none', label: 'Nobody' },
  ])
})

test('options leave out Me when I own none, and Nobody when every one has someone', () => {
  expect(ownerOptions([orgs[2]], 'ana@example.com').map((o) => o.label)).toEqual(['Anyone', 'rui'])
})

test('other owners are sorted by name', () => {
  const many = [org({ id: 1, owner_email: 'zed@example.com' }), org({ id: 2, owner_email: 'bo@example.com' })]
  expect(ownerOptions(many, 'me@example.com').map((o) => o.label)).toEqual(['Anyone', 'bo', 'zed'])
})

test('a stale ?owner=none is labelled Nobody', () => {
  const owned = [orgs[0]]
  expect(ownerOptions(owned, 'ana@example.com', 'none')[2]).toEqual({ value: 'none', label: 'Nobody' })
})

test('an active owner nobody matches is still listed', () => {
  expect(ownerOptions(orgs, 'ana@example.com', 'gone@example.com')[4]).toEqual({ value: 'gone@example.com', label: 'gone' })
  expect(ownerOptions(orgs, 'ana@example.com', 'rui@example.com')).toHaveLength(4)
})

test('other people are listed by their name from the team list', () => {
  const team = [{ email: 'rui@example.com', name: 'Rui Costa' }]
  expect(ownerOptions(orgs, 'ana@example.com', undefined, team).map((o) => o.label)).toEqual(['Anyone', 'Me', 'Rui Costa', 'Nobody'])
})

test('the choice follows the person to another page, and an owner in the address wins', async () => {
  const user = userEvent.setup()
  const first = renderApp(<Routes><Route path="*" element={<Page />} /></Routes>, '/leads/list')
  await user.click(screen.getByRole('button', { name: 'pick ana' }))
  first.unmount()
  app('/clients')
  expect(await screen.findByText('at ?owner=ana%40example.com')).toBeInTheDocument()
  expect(screen.getByText('shown 2')).toBeInTheDocument()
})

test('an owner in the address becomes the remembered one', () => {
  app('/leads/list?owner=rui%40example.com')
  expect(localStorage.getItem('binder.owner')).toBe('rui@example.com')
})

test('choosing Anyone is remembered and leaves the address clean', async () => {
  const user = userEvent.setup()
  localStorage.setItem('binder.owner', 'none')
  app()
  expect(await screen.findByText('shown 1')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'pick anyone' }))
  expect(screen.getByText('at')).toBeInTheDocument()
  expect(localStorage.getItem('binder.owner')).toBe('')
})
