import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { api } from '../../api/endpoints'
import type { Org } from '../../api/types'
import { useApi } from '../../lib/useApi'
import { AT, brief, contact, interaction, org, research, suggestion } from '../../test/fixtures'
import { renderApp, stubFetch } from '../../test/render'
import { OrgDetail } from './OrgDetail'

function Drawer({ onChanged }: { onChanged: (o: Org) => void }) {
  const o = useApi(() => api.orgBySlug('acme'), [])
  if (!o.data) return null
  return <OrgDetail frame="drawer" org={o.data} setOrg={o.setData} reloadOrg={o.reload} onChanged={onChanged} />
}

test('in the drawer, saving a log reports the reloaded record with its new last contact', async () => {
  const user = userEvent.setup()
  let loads = 0
  stubFetch({
    'GET /api/orgs/by-slug/acme': () => (loads++ === 0 ? org() : org({ last_contact: AT })),
    'GET /api/orgs/1/contacts': () => [],
    'GET /api/orgs/1/timeline': () => [],
    'GET /api/orgs/1/research': () => [],
    'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
    'POST /api/orgs/1/interactions': () => interaction(),
  })
  const onChanged = vi.fn()
  renderApp(<Drawer onChanged={onChanged} />)
  await screen.findByText('No next steps.')
  await user.click(within(document.getElementById('timeline')!).getByRole('button', { name: 'Add past step' }))
  expect(onChanged).not.toHaveBeenCalled()
  const dialog = await screen.findByRole('dialog')
  await user.type(within(dialog).getByLabelText(/What happened/), 'Kick-off')
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(onChanged.mock.calls[0][0].last_contact).toBe(AT)
})

const detailRoutes = {
  'GET /api/orgs/by-slug/acme': () => org({ tags: ['warm'] }),
  'GET /api/orgs/1/contacts': () => [],
  'GET /api/orgs/1/timeline': () => [],
  'GET /api/orgs/1/research': () => [],
  'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
}

test('in the drawer, picking a kind saves it and says where the record moved', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...detailRoutes, 'PATCH /api/orgs/1': () => org({ kind: 'partner', status: 'identified' }) })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Kind' }), 'Partner')
  expect(await screen.findByText('Acme moved to Identified as a partner.')).toBeInTheDocument()
  expect(calls.find((c) => c.key === 'PATCH /api/orgs/1')!.body).toEqual({ kind: 'partner', updated_at: expect.any(String) })
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/moved to/)).toBeNull()
})

test('in the drawer, a move to partner names what it cleared, and only that', async () => {
  const user = userEvent.setup()
  const before = org({ website: 'https://acme.example.com', sector: 'retail_ecommerce', size: null, introduced_by_id: 7,
                       introduced_by: { id: 7, slug: 'pat', name: 'Pat', kind: 'partner' } })
  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': () => before,
    'PATCH /api/orgs/1': () => org({ kind: 'partner', status: 'identified', website: 'https://acme.example.com', sector: 'retail_ecommerce' }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Kind' }), 'Partner')
  expect(await screen.findByText('Acme moved to Identified as a partner. Cleared: introducer.')).toBeInTheDocument()
})

test('in the drawer, a company is never offered referrer, and a referrer only itself', async () => {
  stubFetch(detailRoutes)
  const { unmount } = renderApp(<Drawer onChanged={() => {}} />)
  const options = async () => within(await screen.findByRole('combobox', { name: 'Kind' })).getAllByRole('option').map((o) => o.textContent)
  expect(await options()).toEqual(['Lead', 'Partner'])
  unmount()
  stubFetch({ ...detailRoutes, 'GET /api/orgs/by-slug/acme': () => org({ kind: 'referrer', status: 'identified' }) })
  renderApp(<Drawer onChanged={() => {}} />)
  expect(await options()).toEqual(['Referrer'])
})

test('in the drawer, a partner moved to lead says how many records lost their link to it', async () => {
  const user = userEvent.setup()
  const introduced = [1, 2].map((i) => ({ id: 10 + i, slug: `o${i}`, name: `Org ${i}`, kind: 'lead' as const, status: 'lead' }))
  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': () => org({ kind: 'partner', status: 'active', introduced }),
    'PATCH /api/orgs/1': () => org(),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Kind' }), 'Lead')
  expect(await screen.findByText('Acme moved to Lead as a lead. Cleared: the link from 2 records it introduced.')).toBeInTheDocument()
})

test('in the drawer, a refused kind shows the message and the slider stays on the old kind', async () => {
  const user = userEvent.setup()
  stubFetch({
    ...detailRoutes,
    'PATCH /api/orgs/1': () => new Response(JSON.stringify({ detail: 'A record that introduces others cannot become a lead' }), { status: 422 }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Kind' }), 'Partner')
  expect(await screen.findByText(/cannot become a lead/)).toBeInTheDocument()
  expect(screen.getByRole('slider', { name: 'Kind' })).toHaveAttribute('aria-valuetext', 'Lead')
})

test('in the drawer, Tags are shown as plain display, not a field', async () => {
  stubFetch(detailRoutes)
  renderApp(<Drawer onChanged={() => {}} />)
  expect(await screen.findByText('warm')).toBeInTheDocument()
  expect(screen.queryByLabelText('Tags')).toBeNull()
})

test('in the drawer, every field is always there, with a dash when it is empty', async () => {
  stubFetch({ ...detailRoutes, 'GET /api/orgs/by-slug/acme': () => org() })
  renderApp(<Drawer onChanged={() => {}} />)
  await screen.findByText('No next steps.')
  for (const name of ['Type', 'Handled by', 'Website', 'Phone', 'Introduced by', 'Tags']) {
    const field = screen.getByText(name).parentElement!
    expect(field).toHaveTextContent(name === 'Type' ? 'Lead' : name === 'Handled by' ? 'Ana' : '—')
  }
})

test('in the drawer, the organisation’s phone sits beside its website, and a referrer shows none', async () => {
  stubFetch({ ...detailRoutes, 'GET /api/orgs/by-slug/acme': () => org({ website: 'acme.example.com', phone: '210 111 111' }) })
  const { unmount } = renderApp(<Drawer onChanged={() => {}} />)
  expect(await screen.findByRole('link', { name: '210 111 111' })).toHaveAttribute('href', 'tel:210 111 111')
  expect(screen.getByText('Phone')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'acme.example.com' })).toBeInTheDocument()
  unmount()

  stubFetch({ ...detailRoutes, 'GET /api/orgs/by-slug/acme': () => org({ phone: '210 111 111' }) })
  const second = renderApp(<Drawer onChanged={() => {}} />)
  expect(await screen.findByRole('link', { name: '210 111 111' })).toBeInTheDocument()
  second.unmount()

  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': () => org({ kind: 'referrer', status: 'identified', phone: '210 111 111',
                                              person: { contact_id: 4, email: null, phone: '912 000 000', linkedin_url: null } }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  expect(await screen.findByRole('link', { name: '912 000 000' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: '210 111 111' })).toBeNull()
})

test.each([['lead', true], ['referrer', false]] as const)('research on a %s offers to add a suggested person: %s', async (kind, offered) => {
  const own = contact({ id: 4, name: 'Pat Example', is_referrer: kind === 'referrer' })
  const run = research({
    brief: brief({
      people: [
        { name: 'Pat Example', role: '', contact_id: 4, why: '' },
        { name: 'Sam Example', role: 'Head of Product', contact_id: null, why: '' },
      ],
    }),
  })
  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': () => org(kind === 'referrer'
      ? { kind, status: 'identified', person: { contact_id: 4, email: null, phone: null, linkedin_url: null } }
      : {}),
    'GET /api/orgs/1/contacts': () => [own],
    'GET /api/orgs/1/research': () => [run],
    'GET /api/contacts/4/research': () => [run],
  })
  renderApp(<Drawer onChanged={() => {}} />)
  // The tag shows once the contacts are in, which is when the button would too.
  expect(await screen.findByText('In Binder')).toBeInTheDocument()
  expect(screen.getByText('Sam Example')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add Sam Example' }) !== null).toBe(offered)
})

test('in the drawer, ticking a next step reloads the record and the timeline', async () => {
  const user = userEvent.setup()
  const step = { id: 4, org_id: 1, type: 'call', channel: null, text: 'Call Bo', due: null, start_time: null, duration_minutes: null, contact_ids: [], created_at: AT, updated_at: AT, updated_by: 'ana@example.com' }
  let loads = 0
  const calls = stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': () => (loads++ === 0 ? org({ next_step: 'Call Bo', steps: [step] }) : org()),
    'POST /api/steps/4/done': () => org(),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.click(await screen.findByRole('checkbox', { name: 'Mark done: Call Bo' }))
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Mark done: Call Bo' })).toBeNull())
  expect(calls.filter((c) => c.key === 'GET /api/orgs/1/timeline')).toHaveLength(2)
})

test('in the drawer, Next steps sits above the Timeline, lists the steps and has no Next step fields or Mark done', async () => {
  const step = { id: 4, org_id: 1, type: 'call', channel: null, text: 'Call Bo', due: '2026-12-05', start_time: '10:00', duration_minutes: 60, contact_ids: [5], created_at: AT, updated_at: AT, updated_by: 'ana@example.com' }
  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': () => org({ next_step: 'Call Bo', next_step_due: '2026-12-05', steps: [step] }),
    'GET /api/orgs/1/contacts': () => [contact()],
  })
  renderApp(<Drawer onChanged={() => {}} />)
  const next = await screen.findByText('Next steps')
  const timeline = screen.getByText('Timeline')
  expect(next.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const section = document.getElementById('next-steps')!
  expect(await within(section).findByText('Call Bo')).toBeInTheDocument()
  expect(section).toHaveTextContent(/10:00 to 11:00/)
  expect(await within(section).findByText(/Bo · Next/)).toBeInTheDocument()
  expect(screen.queryByLabelText('Next step')).toBeNull()
  expect(screen.queryByLabelText('Next step due')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Mark done' })).toBeNull()
})

test('in the drawer, a record with no steps says so', async () => {
  stubFetch(detailRoutes)
  renderApp(<Drawer onChanged={() => {}} />)
  expect(await screen.findByText('No next steps.')).toBeInTheDocument()
})

test('in the drawer, the two Add buttons open the form on their own kind', async () => {
  const user = userEvent.setup()
  stubFetch(detailRoutes)
  renderApp(<Drawer onChanged={() => {}} />)
  await screen.findByText('No next steps.')
  await user.click(within(document.getElementById('next-steps')!).getByRole('button', { name: 'Add next step' }))
  let dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByRole('radio', { name: 'Next step' })).toBeChecked()
  expect(within(dialog).getByLabelText(/What's next/)).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await user.click(within(document.getElementById('timeline')!).getByRole('button', { name: 'Add past step' }))
  dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByRole('radio', { name: 'Past step' })).toBeChecked()
  expect(within(dialog).getByLabelText(/What happened/)).toBeInTheDocument()
})

test('in the drawer, a next step saved from the form reloads the record', async () => {
  const user = userEvent.setup()
  let loads = 0
  const calls = stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': () => (loads++, org()),
    'POST /api/orgs/1/steps': () => ({ ...org().steps, id: 9 }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await screen.findByText('No next steps.')
  await user.click(within(document.getElementById('next-steps')!).getByRole('button', { name: 'Add next step' }))
  const dialog = await screen.findByRole('dialog')
  await user.type(within(dialog).getByLabelText(/What's next/), 'Ring Bo')
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(loads).toBe(2))
  expect(calls.find((c) => c.key === 'POST /api/orgs/1/steps')!.body).toMatchObject({ text: 'Ring Bo', due: null, start_time: null })
})

test('the record\'s open suggested messages show above its next steps, and Mark sent reloads them and the timeline', async () => {
  const user = userEvent.setup()
  let open = true
  let timelines = 0
  stubFetch({
    'GET /api/orgs/by-slug/acme': () => org(),
    'GET /api/orgs/1/contacts': () => [],
    'GET /api/orgs/1/timeline': () => { timelines++; return [] },
    'GET /api/orgs/1/research': () => [],
    'GET /api/orgs/1/work': () => ({ tasks: [], fetched_at: AT, error: null, refreshing: false }),
    'GET /api/orgs/1/suggestions': () => (open ? [suggestion()] : []),
    'POST /api/suggestions/9/sent': () => { open = false; return suggestion({ state: 'sent' }) },
  })
  renderApp(<Drawer onChanged={() => {}} />)
  expect(await screen.findByText('Hi Bo, any news on the proposal?')).toBeInTheDocument()
  const before = timelines
  await user.click(screen.getByRole('button', { name: 'Mark sent' }))
  await waitFor(() => expect(screen.queryByText('Hi Bo, any news on the proposal?')).toBeNull())
  expect(timelines).toBeGreaterThan(before)
})

test.each([
  ['light', ['overview', 'timeline', 'research', 'people']],
  ['offdesk', ['overview', 'people', 'research', 'timeline']],
  ['offdesk-dark', ['overview', 'people', 'research', 'timeline']],
])('on the page, the %s theme puts the sections in its own order', async (theme, order) => {
  localStorage.setItem('binder-appearance', theme)
  stubFetch({
    'GET /api/orgs/by-slug/acme': () => org(),
    'GET /api/orgs/1/contacts': () => [contact()],
    'GET /api/orgs/1/timeline': () => [interaction()],
    'GET /api/orgs/1/suggestions': () => [],
    'GET /api/orgs/1/research': () => [],
  })
  function Page() {
    const o = useApi(() => api.orgBySlug('acme'), [])
    if (!o.data) return null
    return <OrgDetail frame="page" org={o.data} setOrg={o.setData} reloadOrg={o.reload} />
  }
  const { container } = renderApp(<Page />)
  await screen.findByRole('heading', { name: 'People' })
  const ids = [...container.querySelectorAll('[id]')].map((e) => e.id)
  expect(ids.filter((id) => order.includes(id))).toEqual(order)
  localStorage.removeItem('binder-appearance')
})
