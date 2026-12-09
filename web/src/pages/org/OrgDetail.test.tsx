import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { api } from '../../api/endpoints'
import type { Org } from '../../api/types'
import { useApi } from '../../lib/useApi'
import { AT, brief, contact, interaction, org, research } from '../../test/fixtures'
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
  await user.click(await screen.findByRole('button', { name: 'Log' }))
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

test('in the drawer, Next step, its date and Tags save through PATCH', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...detailRoutes, 'PATCH /api/orgs/1': () => org({ next_step: 'Call' }) })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.type(await screen.findByLabelText('Next step'), 'Call{Enter}')
  await waitFor(() => expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(1))
  expect(calls.find((c) => c.key === 'PATCH /api/orgs/1')!.body).toMatchObject({ next_step: 'Call' })
  await user.clear(screen.getByLabelText('Tags'))
  await user.type(screen.getByLabelText('Tags'), 'a, b')
  await user.tab()
  await waitFor(() => expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(2))
  expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')[1].body).toMatchObject({ tags: ['a', 'b'] })
})

test('in the drawer, an edit made while another save runs is kept and saved when it ends', async () => {
  const user = userEvent.setup()
  const LATER = '2026-11-10T12:05:00.000000+00:00'
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let patches = 0
  const calls = stubFetch({
    ...detailRoutes,
    'PATCH /api/orgs/1': async () => {
      if (++patches > 1) return org({ next_step: 'Call', tags: ['warm', 'x'], updated_at: LATER })
      await held
      return org({ next_step: 'Call', tags: ['warm'], updated_at: LATER })
    },
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.type(await screen.findByLabelText('Next step'), 'Call{Enter}')
  await user.type(screen.getByLabelText('Tags'), ', x')
  await user.tab()
  expect(screen.getByLabelText('Tags')).toHaveValue('warm, x')
  expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(1)
  release()
  await waitFor(() => expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(2))
  // Sent against the record the first save brought back, and the first field's Enter and blur saved it once.
  expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')[1].body).toEqual({ tags: ['warm', 'x'], updated_at: LATER })
  await waitFor(() => expect(screen.getByLabelText('Tags')).toHaveValue('warm, x'))
  expect(screen.getByLabelText('Next step')).toHaveValue('Call')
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

const withStep = () => org({ next_step: 'Send the proposal', next_step_due: '2026-12-01' })

test('in the drawer, Mark done clears the fields, shows the note and tells the page behind', async () => {
  const user = userEvent.setup()
  let done = false
  const calls = stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': withStep,
    'GET /api/orgs/1/timeline': () => (done
      ? [{ ...interaction({ type: 'note', summary: 'Done: Send the proposal' }), kind: 'interaction', by_email: 'ana@example.com', at: AT }]
      : []),
    'POST /api/orgs/1/next-step/done': () => {
      done = true
      return org({ updated_at: '2026-12-02T10:00:00.000000+00:00' })
    },
  })
  const onChanged = vi.fn()
  renderApp(<Drawer onChanged={onChanged} />)
  await user.click(await screen.findByRole('button', { name: 'Mark done' }))
  expect(await screen.findByText('Done: Send the proposal')).toBeInTheDocument()
  expect(screen.getByLabelText('Next step')).toHaveValue('')
  expect(screen.getByLabelText('Next step due')).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Mark done' })).toBeNull()
  expect(onChanged).toHaveBeenCalledTimes(1)
  expect(calls.find((c) => c.key === 'POST /api/orgs/1/next-step/done')!.body).toEqual({ updated_at: withStep().updated_at })
})

test('a record with no next step has no Mark done', async () => {
  stubFetch(detailRoutes)
  renderApp(<Drawer onChanged={() => {}} />)
  expect(await screen.findByLabelText('Next step')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Mark done' })).toBeNull()
})

test('Mark done over unsaved typing saves the typing and marks nothing', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': withStep,
    'PATCH /api/orgs/1': () => org({ next_step: 'Book the room', next_step_due: '2026-12-01' }),
    'POST /api/orgs/1/next-step/done': () => org(),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  const field = await screen.findByLabelText('Next step')
  await user.clear(field)
  await user.type(field, 'Book the room')
  await user.click(screen.getByRole('button', { name: 'Mark done' }))
  expect(await screen.findByText(/Not marked done yet/)).toBeInTheDocument()
  expect(field).toHaveValue('Book the room')
  expect(calls.find((c) => c.key === 'PATCH /api/orgs/1')!.body).toMatchObject({ next_step: 'Book the room' })
  expect(calls.map((c) => c.key)).not.toContain('POST /api/orgs/1/next-step/done')
  await user.click(screen.getByRole('button', { name: 'Mark done' }))
  await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/orgs/1/next-step/done'))
})

test('a stale Mark done shows their version and says so', async () => {
  const user = userEvent.setup()
  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': withStep,
    'POST /api/orgs/1/next-step/done': () => new Response(
      JSON.stringify({ detail: 'Stale', current: org({ next_step: 'Their step' }) }), { status: 409 }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.click(await screen.findByRole('button', { name: 'Mark done' }))
  expect(await screen.findByText(/Someone changed this/)).toBeInTheDocument()
  expect(screen.getByLabelText('Next step')).toHaveValue('Their step')
})

test('the Next step fields are closed while Mark done is on its way', async () => {
  const user = userEvent.setup()
  let answer: (o: Org) => void = () => {}
  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': withStep,
    'POST /api/orgs/1/next-step/done': () => new Promise<Org>((resolve) => { answer = resolve }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.click(await screen.findByRole('button', { name: 'Mark done' }))
  expect(screen.getByLabelText('Next step')).toBeDisabled()
  expect(screen.getByLabelText('Next step due')).toBeDisabled()
  answer(org())
  // The field opens one render before it shows the new record's value (the value is copied in an effect), so wait
  // for both together.
  await waitFor(() => {
    expect(screen.getByLabelText('Next step')).toBeEnabled()
    expect(screen.getByLabelText('Next step')).toHaveValue('')
  })
  expect(screen.getByLabelText('Next step due')).toBeEnabled()
})

test('a record arriving from another save leaves unsent typing in the Next step field', async () => {
  const user = userEvent.setup()
  let answer: (o: Org) => void = () => {}
  const calls = stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': withStep,
    'PATCH /api/orgs/1': () => new Promise<Org>((resolve) => { answer = resolve }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.type(await screen.findByLabelText('Tags'), 'warm')
  const field = screen.getByLabelText('Next step')
  await user.click(field) // leaving Tags saves it
  await user.clear(field)
  await user.type(field, 'Half typed')
  answer(org({ tags: ['warm'], next_step: 'Their step' }))
  await waitFor(() => expect(screen.getByLabelText('Tags')).toHaveValue('warm'))
  expect(field).toHaveValue('Half typed')
  expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(1)
})

test('a field holding only a trailing space takes a newer value from another save', async () => {
  const user = userEvent.setup()
  stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': withStep,
    'PATCH /api/orgs/1': () => org({ tags: ['cold'], next_step: 'Their step' }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  await user.type(await screen.findByLabelText('Tags'), ' ')
  const step = screen.getByLabelText('Next step')
  await user.click(step)
  await user.type(step, 'x')
  await user.tab() // leaving Next step saves it, and the reply carries tags from another save
  await waitFor(() => expect(screen.getByLabelText('Tags')).toHaveValue('cold'))
})

test('typing again with the warning showing, Mark done warns again and marks nothing', async () => {
  const user = userEvent.setup()
  let step = 'Send the proposal'
  const calls = stubFetch({
    ...detailRoutes,
    'GET /api/orgs/by-slug/acme': withStep,
    'PATCH /api/orgs/1': () => org({ next_step: (step += '!'), next_step_due: '2026-12-01' }),
  })
  renderApp(<Drawer onChanged={() => {}} />)
  const field = await screen.findByLabelText('Next step')
  const button = await screen.findByRole('button', { name: 'Mark done' })
  for (const round of [1, 2]) {
    await user.type(field, '!')
    await user.click(button)
    expect(await screen.findByText(/Not marked done yet/)).toBeInTheDocument()
    await waitFor(() => expect(calls.filter((c) => c.key === 'PATCH /api/orgs/1')).toHaveLength(round))
    await waitFor(() => expect(field).toHaveValue(step))
  }
  // The warning sits after the button, so its coming and going never moves it.
  expect(button.compareDocumentPosition(screen.getByText(/Not marked done yet/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(calls.map((c) => c.key)).not.toContain('POST /api/orgs/1/next-step/done')
})

test('in the drawer, ticking a planned step reloads the record and the timeline', async () => {
  const user = userEvent.setup()
  const step = { id: 4, org_id: 1, type: 'call', text: 'Call Bo', due: null, start_time: null, duration_minutes: null, contact_ids: [], created_at: AT, updated_at: AT, updated_by: 'ana@example.com' }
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
