import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { AT, org } from '../test/fixtures'
import { renderApp, stubFetch } from '../test/render'
import { OrgDrawer } from './OrgDrawer'

const acme = org({ id: 1, slug: 'acme', name: 'Acme', sector: 'Retail' })
const routes = {
  'GET /api/orgs/by-slug/acme': () => acme,
  'GET /api/orgs/1/contacts': () => [],
  'GET /api/orgs/1/timeline': () => [],
  'GET /api/orgs/1/research': () => [],
  'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
}

test('with no slug nothing shows', () => {
  stubFetch(routes)
  renderApp(<OrgDrawer slug={undefined} onClose={() => {}} />)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a slug loads the organisation into a drawer named after it', async () => {
  stubFetch(routes)
  renderApp(<OrgDrawer slug="acme" onClose={() => {}} />)
  expect(await screen.findByRole('dialog', { name: 'Acme' })).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Open page' })).toHaveAttribute('href', '/o/acme')
  expect(screen.getByText('Retail')).toBeInTheDocument()
})

test('Edit and Open page sit in the drawer head, Add in the Next steps and Timeline headings; the stage slider is at the top of the body', async () => {
  stubFetch(routes)
  renderApp(<OrgDrawer slug="acme" onClose={() => {}} />)
  const dialog = await screen.findByRole('dialog', { name: 'Acme' })
  const head = dialog.querySelector('[data-slot=sheet-header]') as HTMLElement
  const body = dialog.querySelector('[data-slot=sheet-body]') as HTMLElement
  const open = await within(head).findByRole('link', { name: 'Open page' })
  expect(open).toHaveAttribute('href', '/o/acme')
  expect(open).toHaveAttribute('data-slot', 'button')
  for (const name of ['Edit']) {
    expect(within(head).getByRole('button', { name })).toBeInTheDocument()
    expect(within(body).queryByRole('button', { name })).toBeNull()
  }
  expect(within(body).queryByRole('link', { name: 'Open page' })).toBeNull()
  expect(within(head).queryByRole('button', { name: 'Status' })).toBeNull()
  expect(within(head).queryByRole('button', { name: /^Add/ })).toBeNull()
  for (const id of ['#next-steps', '#timeline']) {
    const section = body.querySelector(id) as HTMLElement
    expect(within(section).getByRole('button', { name: id === '#timeline' ? 'Add past step' : 'Add next step' }).closest('summary')).not.toBeNull()
  }
  const stage = within(body).getByRole('slider', { name: 'Status' })
  expect(stage).toHaveAttribute('aria-valuetext', 'Lead')
  expect(body.querySelector('[data-slot=sheet-section]')!.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
})

test('type, handler and website are fields in Overview, with no meta line above', async () => {
  stubFetch({ ...routes, 'GET /api/orgs/by-slug/acme': () => org({ ...acme, website: 'https://acme.test' }) })
  renderApp(<OrgDrawer slug="acme" onClose={() => {}} />)
  const overview = (await screen.findByRole('heading', { level: 3, name: 'Overview' })).closest('details')!
  expect(within(overview).getByText('Type')).toBeInTheDocument()
  expect(within(overview).getByText('Handled by')).toBeInTheDocument()
  expect(within(overview).getByRole('link', { name: 'https://acme.test' })).toHaveAttribute('href', 'https://acme.test')
  expect(screen.queryByText(/handled by/)).toBeNull()
})

test('Add in the Timeline heading opens the form owned by the detail, on a past step', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  renderApp(<OrgDrawer slug="acme" onClose={() => {}} />)
  const heading = await screen.findByRole('heading', { level: 3, name: 'Timeline' })
  await user.click(within(heading.closest('details')!).getByRole('button', { name: 'Add past step' }))
  expect(await screen.findByLabelText(/What happened/)).toBeInTheDocument()
})

test('a status change in the drawer is reported to the page behind', async () => {
  const user = userEvent.setup()
  const onChanged = vi.fn()
  stubFetch({ ...routes, 'PATCH /api/orgs/1': () => org({ ...acme, status: 'contacted' }) })
  renderApp(<OrgDrawer slug="acme" onClose={() => {}} onChanged={onChanged} />)
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Status' }), 'Contacted')
  await vi.waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ status: 'contacted' })))
})

test('closing hands focus to the element that opened this organisation, even if the list re-rendered', async () => {
  const user = userEvent.setup()
  stubFetch(routes)
  function Harness() {
    const [open, setOpen] = useState(false)
    const [version, setVersion] = useState(0)
    return (
      <>
        {/* A new key stands for the list behind re-rendering and replacing the card that opened the drawer. */}
        <a key={version} href="/o/acme" data-org-open="acme" onClick={(e) => { e.preventDefault(); setOpen(true) }}>Acme card</a>
        <button onClick={() => setVersion((v) => v + 1)}>Refresh list</button>
        <OrgDrawer slug={open ? 'acme' : undefined} onClose={() => setOpen(false)} />
      </>
    )
  }
  renderApp(<Harness />)
  await user.click(screen.getByRole('link', { name: 'Acme card' }))
  await screen.findByRole('dialog', { name: 'Acme' })
  act(() => screen.getByRole('button', { name: 'Refresh list', hidden: true }).click())
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('link', { name: 'Acme card' })).toHaveFocus()
})

test('while loading the title is the slug, and a failed load offers Retry', async () => {
  const user = userEvent.setup()
  let ok = false
  stubFetch({ ...routes, 'GET /api/orgs/by-slug/acme': () => (ok ? acme : new Response(JSON.stringify({ detail: 'Down' }), { status: 500 })) })
  renderApp(<OrgDrawer slug="acme" onClose={() => {}} />)
  expect(screen.getByRole('dialog', { name: 'acme' })).toBeInTheDocument()
  const retry = await screen.findByRole('button', { name: 'Retry' })
  ok = true
  await user.click(retry)
  expect(await screen.findByRole('dialog', { name: 'Acme' })).toBeInTheDocument()
})

test('the drawer can be resized and its sections fold, with Timeline in the side column', async () => {
  stubFetch(routes)
  renderApp(<OrgDrawer slug="acme" onClose={() => {}} />)
  const dialog = await screen.findByRole('dialog', { name: 'Acme' })
  expect(within(dialog).getByRole('separator')).toBeInTheDocument()
  await within(dialog).findByRole('heading', { level: 3, name: 'Overview' })
  expect(dialog.querySelector('details[data-slot=sheet-section]#overview')).not.toBeNull()
  expect(dialog.querySelector('[data-slot=sheet-fields-side] #timeline')).not.toBeNull()
})
