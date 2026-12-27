import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { Route, Routes, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import * as embeddedModule from '../lib/embedded'
import { org } from '../test/fixtures'
import { renderApp, SESSION, stubFetch } from '../test/render'
import { Layout } from './Layout'
import { useNewOrg, type NewOrgContext } from './newOrg'

function Where() {
  const l = useLocation()
  return <p>at {l.pathname + l.search}</p>
}

function app(path = '/') {
  return renderApp(
    <Routes>
      <Route element={<Layout />}>
        <Route path="*" element={<Where />} />
      </Route>
    </Routes>,
    path,
  )
}

const openAccount = async (name = 'Account, Ana') => {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name }))
  await screen.findByRole('menu')
  return user
}

test('the top bar shows the nav and who is signed in', async () => {
  app()
  expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/')
  expect(screen.getByRole('link', { name: 'Leads' })).toHaveAttribute('href', '/leads')
  expect(screen.getByRole('link', { name: 'Clients' })).toHaveAttribute('href', '/clients')
  expect(screen.getByRole('link', { name: 'Partners & referrers' })).toHaveAttribute('href', '/partners')
  expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute('href', '/calendar')
  expect(screen.queryByRole('link', { name: 'List' })).toBeNull()
  expect(screen.queryByText('Ana')).toBeNull()
  await openAccount()
  expect(screen.getByText('Ana')).toBeInTheDocument()
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(6)
  expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument()
})

test('Sign out in the account menu posts to /auth/logout', async () => {
  const sent: string[] = []
  const submit = (e: Event) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    sent.push(`${form.method} ${form.getAttribute('action')}`)
  }
  document.addEventListener('submit', submit)
  app()
  const user = await openAccount()
  await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
  expect(sent).toEqual(['post /auth/logout'])
  document.removeEventListener('submit', submit)
})

test('a long name is cut to one line, with the whole of it in its title', async () => {
  const name = 'Ana Maria da Conceição Albuquerque e Vasconcelos de Sampaio'
  renderApp(<Routes><Route element={<Layout />}><Route path="*" element={<Where />} /></Route></Routes>, '/', { ...SESSION, me: { ...SESSION.me, name } })
  await openAccount(`Account, ${name}`)
  expect(screen.getByText(name)).toHaveClass('truncate')
  expect(screen.getByText(name)).toHaveAttribute('title', name)
})

test('slash focuses search, and typing opens the results page', async () => {
  const user = userEvent.setup()
  app()
  await user.keyboard('/')
  const box = screen.getByRole('searchbox', { name: 'Search' })
  expect(box).toHaveFocus()
  await user.keyboard('acme')
  expect(box).toHaveValue('acme')
  expect(await screen.findByText('at /search?q=acme')).toBeInTheDocument()
})

test('slash inside a field types a slash', async () => {
  const user = userEvent.setup()
  app()
  const box = screen.getByRole('searchbox', { name: 'Search' })
  await user.click(box)
  await user.keyboard('a/b')
  expect(box).toHaveValue('a/b')
})

test('the box shows the query when the page opens on search', () => {
  app('/search?q=bolt')
  expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('bolt')
})

test('on a phone the search is an icon that opens, and its X clears it and closes it', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }))
  const user = userEvent.setup()
  app('/leads')
  const box = screen.getByRole('searchbox', { name: 'Search' })
  const icon = screen.getByRole('button', { name: 'Search' })
  expect(icon).toHaveAttribute('aria-expanded', 'false')
  await user.click(icon)
  expect(box).toHaveFocus()
  await user.keyboard('acme')
  expect(await screen.findByText('at /search?q=acme')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close search' }))
  expect(icon).toHaveFocus()
  expect(icon).toHaveAttribute('aria-expanded', 'false')
  expect(box).toHaveValue('')
  expect(await screen.findByText('at /search')).toBeInTheDocument()
  vi.unstubAllGlobals()
})

test('a pending search is dropped when the page changes first', async () => {
  const user = userEvent.setup()
  app()
  await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'ac')
  await user.click(screen.getByRole('link', { name: 'Leads' }))
  await new Promise((r) => setTimeout(r, 400))
  expect(screen.getByText('at /leads')).toBeInTheDocument()
  expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('')
})

function Nav() {
  const navigate = useNavigate()
  return (
    <>
      <button onClick={() => navigate('/search?q=two')}>go two</button>
      <button onClick={() => navigate(-1)}>back</button>
    </>
  )
}

test('the box follows the URL on back and forward', async () => {
  const user = userEvent.setup()
  renderApp(
    <Routes>
      <Route element={<Layout />}>
        <Route path="*" element={<Nav />} />
      </Route>
    </Routes>,
    '/search?q=one',
  )
  const box = screen.getByRole('searchbox', { name: 'Search' })
  await user.click(screen.getByRole('button', { name: 'go two' }))
  expect(box).toHaveValue('two')
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(box).toHaveValue('one')
})

test('clearing the box on the search page leaves the query', async () => {
  const user = userEvent.setup()
  app('/search?q=one')
  await user.clear(screen.getByRole('searchbox', { name: 'Search' }))
  expect(await screen.findByText('at /search')).toBeInTheDocument()
})

test('slash is ignored while a modal is open', async () => {
  const user = userEvent.setup()
  renderApp(
    <>
      <Layout />
      <div data-slot="dialog-content" />
    </>,
  )
  await user.keyboard('/')
  expect(screen.getByRole('searchbox', { name: 'Search' })).not.toHaveFocus()
})

test('slash does nothing while a drawer is open', async () => {
  const user = userEvent.setup()
  app()
  const panel = document.createElement('div')
  panel.setAttribute('data-slot', 'sheet-content')
  document.body.appendChild(panel)
  await user.keyboard('/')
  expect(screen.getByRole('searchbox', { name: 'Search' })).not.toHaveFocus()
  panel.remove()
})

/** Opens the shared form and takes nothing back, as a page that lists no organisations would. */
function Opens() {
  const { open } = useOutletContext<NewOrgContext>()
  return <button onClick={() => open()}>open the form</button>
}

async function addOrganisation(path: string) {
  const user = userEvent.setup()
  stubFetch({ 'POST /api/orgs': (b) => org({ name: (b as { name: string }).name, slug: 'newco' }) })
  renderApp(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Opens />} />
        <Route path="*" element={<Where />} />
      </Route>
    </Routes>,
    path,
  )
  await user.click(screen.getByRole('button', { name: 'open the form' }))
  await user.type(screen.getByLabelText(/^Name/), 'Newco')
  await user.click(screen.getByRole('button', { name: 'Save' }))
}

function Lists() {
  const [seen, setSeen] = useState('nothing')
  const add = useNewOrg((o) => setSeen(o.slug))
  return <><p>page got {seen}</p><button onClick={() => add()}>Add new</button></>
}

test('a new organisation is handed to the page that registered for it, and does not leave the page', async () => {
  const user = userEvent.setup()
  stubFetch({ 'POST /api/orgs': (b) => org({ name: (b as { name: string }).name, slug: 'newco' }) })
  renderApp(
    <Routes>
      <Route element={<Layout />}>
        <Route path="/leads" element={<Lists />} />
      </Route>
    </Routes>,
    '/leads',
  )
  await user.click(screen.getByRole('button', { name: 'Add new' }))
  await user.type(screen.getByLabelText(/^Name/), 'Newco')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('page got newco')).toBeInTheDocument()
})

test('a new organisation saved from anywhere else opens its page', async () => {
  await addOrganisation('/')
  expect(await screen.findByText('at /o/newco')).toBeInTheDocument()
})

test('a pending search keeps the organisation open in the drawer', async () => {
  const user = userEvent.setup()
  app('/search?q=one&org=acme')
  await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'x')
  expect(await screen.findByText('at /search?q=onex&org=acme')).toBeInTheDocument()
})

test('inside a frame the menu holds Appearance only', async () => {
  vi.spyOn(embeddedModule, 'isEmbedded').mockReturnValue(true)
  app()
  expect(screen.getByRole('link', { name: 'Binder, home' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Leads' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'New' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Account/ })).toBeNull()
  await openAccount('Appearance')
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(6)
  expect(screen.queryByText('Ana')).toBeNull()
  expect(screen.queryByRole('menuitem', { name: 'Sign out' })).toBeNull()
  expect(document.querySelector('form[action="/auth/logout"]')).toBeNull()
  vi.restoreAllMocks()
})

test('on its own the header has the account menu', async () => {
  vi.spyOn(embeddedModule, 'isEmbedded').mockReturnValue(false)
  app()
  expect(screen.getByRole('link', { name: 'Binder, home' })).toBeInTheDocument()
  await openAccount()
  expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument()
  vi.restoreAllMocks()
})
