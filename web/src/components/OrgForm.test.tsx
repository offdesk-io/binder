import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { SearchHit } from '../api/types'
import { contact, org } from '../test/fixtures'
import { renderApp, SESSION, stubFetch } from '../test/render'
import { OrgForm, orgBody, orgForm } from './OrgForm'

const partner = org({ id: 8, name: 'Pixel Partners', slug: 'pixel', kind: 'partner', status: 'identified' })
const referrer = org({ id: 9, name: 'Rui', slug: 'rui', kind: 'referrer', status: 'identified' })
/** What the form asks for on opening, to fill the Introduced by picker. */
const introducers = {
  'GET /api/orgs?kind=partner&sort=name': () => [partner],
  'GET /api/orgs?kind=referrer&sort=name': () => [referrer],
}
const writes = <C extends { key: string }>(calls: C[]) => calls.filter((c) => !c.key.startsWith('GET '))

test('orgBody trims and turns empty into null, splits the tags, and leaves the next step to the steps', () => {
  const f = { ...orgForm(undefined, SESSION.me, SESSION.meta.owners), name: ' Acme ', value: '1200', website: ' ', phone: ' +44 1 ' }
  expect(orgBody(f)).toMatchObject({
    name: 'Acme', phone: '+44 1', value_estimate: 1200, website: null, owner_email: 'ana@example.com',
  })
  expect(orgBody(f).tags).toEqual([])
  expect(orgBody({ ...f, tags: ' warm, , big ,' }).tags).toEqual(['warm', 'big'])
  expect(orgBody(f)).not.toHaveProperty('next_step')
  expect(orgBody({ ...f, kind: 'referrer' })).not.toHaveProperty('phone')
  expect(orgBody({ ...f, kind: 'referrer' })).not.toHaveProperty('value_estimate')
  expect(orgBody(f)).not.toHaveProperty('works_at')
  expect(orgBody({ ...f, value: '' }).value_estimate).toBeNull()
})

test('a new organisation is posted as a lead owned by me', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'POST /api/orgs': (b) => org({ name: (b as { name: string }).name }) })
  const onSaved = vi.fn()
  renderApp(<OrgForm open onClose={() => {}} onSaved={onSaved} />)
  await user.type(screen.getByLabelText(/^Name/), 'Acme')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(writes(calls)[0].body).toMatchObject({ name: 'Acme', kind: 'lead', owner_email: 'ana@example.com' })
  expect(writes(calls)[0].body).toMatchObject({ tags: [] })
  expect(writes(calls)[0].body).not.toHaveProperty('introduced_by_id')
})

test('an edit sends only what changed, and a 409 loads their version', async () => {
  const user = userEvent.setup()
  const mine = org({ size: 'Small' })
  const theirs = org({ size: 'Large', updated_at: '2026-11-11T09:00:00.000000+00:00' })
  const calls = stubFetch({
    ...introducers,
    'PATCH /api/orgs/1': () =>
      new Response(JSON.stringify({ detail: 'Changed since you loaded it', current: theirs }), { status: 409 }),
  })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText('Location'), 'Leeds')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Someone changed this/)).toBeInTheDocument()
  expect(writes(calls)[0].body).toEqual({ location: 'Leeds', updated_at: mine.updated_at })
  expect(screen.getByLabelText('Size')).toHaveValue('Large')
})

test('delete takes two clicks', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'DELETE /api/orgs/1': () => undefined })
  const onDeleted = vi.fn()
  renderApp(<OrgForm open org={org()} onClose={() => {}} onSaved={() => {}} onDeleted={onDeleted} />)
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(writes(calls)).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Delete this organisation' }))
  await waitFor(() => expect(onDeleted).toHaveBeenCalled())
})

test('saving an edit with nothing changed sends no request', async () => {
  const user = userEvent.setup()
  const calls = stubFetch(introducers)
  const mine = org()
  const onSaved = vi.fn()
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={onSaved} />)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(mine))
  expect(writes(calls)).toHaveLength(0)
})

test('an empty name is refused with a message, even by Cmd+Enter', async () => {
  const user = userEvent.setup()
  const calls = stubFetch(introducers)
  const onSaved = vi.fn()
  renderApp(<OrgForm open onClose={() => {}} onSaved={onSaved} />)
  await user.type(screen.getByLabelText(/^Name/), '   {Meta>}{Enter}{/Meta}')
  expect(await screen.findByText('Name is required')).toBeInTheDocument()
  expect(writes(calls)).toHaveLength(0)
  expect(onSaved).not.toHaveBeenCalled()
})

test('a new company can be a lead, client or partner, and a lead or client can be introduced by a partner or referrer', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'POST /api/orgs': () => org() })
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  const kind = within(screen.getByRole('radiogroup', { name: 'Kind' }))
  expect(kind.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Lead', 'Client', 'Partner'])
  await user.type(screen.getByLabelText(/^Name/), 'Acme')
  await user.click(await screen.findByRole('button', { name: 'Introduced by' }))
  expect(screen.getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(['None', 'Pixel Partners (partner)', 'Rui (referrer)'])
  await user.click(screen.getByRole('menuitemradio', { name: 'Rui (referrer)' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toMatchObject({ kind: 'lead', introduced_by_id: 9 })
})

test('a partner or referrer has no Introduced by picker, and no introducer is sent', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'POST /api/orgs': () => org() })
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText(/^Name/), 'Pixel')
  await user.click(screen.getByRole('radio', { name: 'Partner' }))
  expect(screen.queryByRole('button', { name: 'Introduced by' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toMatchObject({ kind: 'partner' })
  expect(writes(calls)[0].body).not.toHaveProperty('introduced_by_id')
})

test('editing can change the kind, and sends the kind with only what else changed', async () => {
  const user = userEvent.setup()
  const mine = org({ id: 1, kind: 'lead' })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org({ kind: 'partner' }) })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  await user.click(screen.getByRole('radio', { name: 'Partner' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ kind: 'partner', updated_at: mine.updated_at })
})

test('editing an introducer sends introduced_by_id, and None sends null', async () => {
  const user = userEvent.setup()
  const mine = org({ id: 1, kind: 'client', status: 'active', introduced_by_id: 8, introduced_by: { id: 8, slug: 'pixel', name: 'Pixel Partners', kind: 'partner' } })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Introduced by' }))
  await user.click(screen.getByRole('menuitemradio', { name: 'None' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ introduced_by_id: null, updated_at: mine.updated_at })
})

test('Handled by lists the team by name with Nobody, defaults to me on a new record, and saves the email', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'POST /api/orgs': () => org() })
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  const handled = screen.getByRole('button', { name: 'Handled by' })
  expect(handled).toHaveTextContent('Ana')
  expect(screen.queryByLabelText('Owner email')).toBeNull()
  await user.click(handled)
  expect(screen.getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(['Nobody', 'Ana', 'Rui'])
  await user.click(screen.getByRole('menuitemradio', { name: 'Rui' }))
  await user.type(screen.getByLabelText(/^Name/), 'Acme')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toMatchObject({ owner_email: 'rui@example.com' })
})

test('Nobody saves null, and someone off the team list stays listed on a record they handle', async () => {
  const user = userEvent.setup()
  const mine = org({ owner_email: 'gone@example.com' })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Handled by' }))
  expect(screen.getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual(['Nobody', 'Ana', 'Rui', 'gone'])
  await user.click(screen.getByRole('menuitemradio', { name: 'Nobody' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ owner_email: null, updated_at: mine.updated_at })
})

test('a new record is handled by nobody when I am not on the team list', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'POST /api/orgs': () => org() })
  const session = { ...SESSION, meta: { ...SESSION.meta, owners: [] } }
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />, '/', session)
  expect(screen.getByRole('button', { name: 'Handled by' })).toHaveTextContent('Nobody')
  await user.type(screen.getByLabelText(/^Name/), 'Acme')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toMatchObject({ owner_email: null })
})

test('Sector is a picker of the seven sectors by name, plus None, and saves the key', async () => {
  const user = userEvent.setup()
  const mine = org({ sector: null })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.queryByRole('textbox', { name: 'Sector' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Sector' }))
  expect(screen.getAllByRole('menuitemradio').map((r) => r.textContent)).toEqual([
    'None', 'Manufacturing', 'Consulting', 'Technology', 'Retail and e-commerce', 'Healthcare', 'Construction and installations', 'Finance',
  ])
  await user.click(screen.getByRole('menuitemradio', { name: 'Retail and e-commerce' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ sector: 'retail_ecommerce', updated_at: mine.updated_at })
})

test('None clears the sector', async () => {
  const user = userEvent.setup()
  const mine = org({ sector: 'healthcare' })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.getByRole('button', { name: 'Sector' })).toHaveTextContent('Healthcare')
  await user.click(screen.getByRole('button', { name: 'Sector' }))
  await user.click(screen.getByRole('menuitemradio', { name: 'None' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ sector: null, updated_at: mine.updated_at })
})

test('Works at saves as works_at on a referrer', async () => {
  const user = userEvent.setup()
  const mine = org({ kind: 'referrer', status: 'identified' })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText('Works at'), 'Costa Kilns')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ works_at: 'Costa Kilns', updated_at: mine.updated_at })
})

test('an existing record offers only its own side of the person/company line', () => {
  stubFetch(introducers)
  const { unmount } = renderApp(<OrgForm open org={org()} onClose={() => {}} onSaved={() => {}} />)
  const kinds = () => within(screen.getByRole('radiogroup', { name: 'Kind' })).getAllByRole('radio').map((r) => r.textContent)
  expect(kinds()).toEqual(['Lead', 'Client', 'Partner'])
  unmount()
  renderApp(<OrgForm open org={org({ kind: 'referrer', status: 'identified' })} onClose={() => {}} onSaved={() => {}} />)
  expect(kinds()).toEqual(['Referrer'])
})

test('a referrer has no Value, and saving one that has a stored value leaves it alone', async () => {
  const user = userEvent.setup()
  const mine = org({ kind: 'referrer', status: 'identified', value_estimate: 500 })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.queryByLabelText('Value (€)')).toBeNull()
  await user.type(screen.getByLabelText('Location'), 'Porto')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ location: 'Porto', updated_at: mine.updated_at })
})

test('a referrer is a person: its form has email, phone, LinkedIn and Works at, and no website, size or sector', async () => {
  const user = userEvent.setup()
  stubFetch(introducers)
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  expect(screen.getByLabelText('Website')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Person' }))
  for (const l of ['Email', 'Phone', 'LinkedIn', 'Works at']) expect(screen.getByLabelText(l)).toBeInTheDocument()
  for (const l of ['Website', 'Size', 'What they do']) expect(screen.queryByLabelText(l)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Sector' })).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'Company' }))
  expect(screen.getByLabelText('Website')).toBeInTheDocument()
  // A lead's phone is its own, not a person's.
  expect(screen.getByLabelText('Phone')).toBeInTheDocument()
  expect(screen.queryByLabelText('Email')).toBeNull()
})

test('the form has Tags but no Next step or date, and its sections run General, Details, Contact, Owner', () => {
  stubFetch(introducers)
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  for (const l of ['Next step', 'Next step due']) expect(screen.queryByLabelText(l)).toBeNull()
  expect(screen.getByLabelText('Tags')).toBeInTheDocument()
  expect(screen.getByText('Separated by commas')).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['General', 'Details', 'Contact', 'Owner'])
})

test('a lead\'s phone is sent as its own phone', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  const mine = org()
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText('Phone'), '+44 20 7946 0000')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ phone: '+44 20 7946 0000', updated_at: mine.updated_at })
})

test('a new referrer posts its person fields and works-at, and no website, size or sector', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'POST /api/orgs': () => org() })
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  await user.click(screen.getByRole('radio', { name: 'Person' }))
  await user.type(screen.getByLabelText(/^Name/), 'Rui Costa')
  await user.type(screen.getByLabelText('Email'), 'rui@example.com')
  await user.type(screen.getByLabelText('LinkedIn'), 'linkedin.com/in/rui')
  await user.type(screen.getByLabelText('Works at'), 'Costa Kilns')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  const body = writes(calls)[0].body as Record<string, unknown>
  expect(body).toMatchObject({
    kind: 'referrer', name: 'Rui Costa', works_at: 'Costa Kilns',
    person: { email: 'rui@example.com', linkedin_url: 'linkedin.com/in/rui' },
  })
  expect(body.person).not.toHaveProperty('phone')
  for (const k of ['website', 'size', 'sector', 'value_estimate']) expect(body).not.toHaveProperty(k)
})

test('editing a referrer sends only the person fields that changed', async () => {
  const user = userEvent.setup()
  const mine = org({
    kind: 'referrer', status: 'identified', works_at: 'Costa Kilns',
    person: { contact_id: 4, email: 'rui@example.com', phone: null, linkedin_url: null },
  })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.getByLabelText('Email')).toHaveValue('rui@example.com')
  await user.type(screen.getByLabelText('Phone'), '+351 900 000 000')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ person: { phone: '+351 900 000 000' }, updated_at: mine.updated_at })
})

test('clearing a person field sends null for it', async () => {
  const user = userEvent.setup()
  const mine = org({
    kind: 'referrer', status: 'identified',
    person: { contact_id: 4, email: 'rui@example.com', phone: '1', linkedin_url: null },
  })
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org() })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  await user.clear(screen.getByLabelText('Phone'))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ person: { phone: null }, updated_at: mine.updated_at })
})

const hit = (o: Partial<SearchHit>): SearchHit => ({
  kind: 'contact', id: 5, org_id: 1, org_name: 'Costa Kilns', org_slug: 'costa', org_status: 'lead', org_kind: 'lead',
  title: 'Marta Example', snippet: '', contact_id: null, key_person: false, ...o,
})
const marta = contact({
  id: 5, name: 'Marta Example', org_name: 'Costa Kilns', email: 'marta@example.com', phone: '+351 900 000 001',
  linkedin_url: 'linkedin.com/in/marta-example',
})
const searching = {
  ...introducers,
  'GET /api/search?q=mar': () => [
    hit({}),
    hit({ id: 6, title: 'Joao Example', org_name: 'Marble Co' }),
    hit({ id: 7, title: 'Mario Example', org_kind: 'referrer', org_name: 'Mario Example' }),
    hit({ id: 1, kind: 'org', title: 'Marble Co' }),
  ],
  'GET /api/contacts/5': () => marta,
}

async function newPerson(routes: Parameters<typeof stubFetch>[0], onClose = () => {}) {
  const user = userEvent.setup()
  const calls = stubFetch(routes)
  renderApp(<OrgForm open onClose={onClose} onSaved={() => {}} />)
  await user.click(screen.getByRole('radio', { name: 'Person' }))
  return { user, calls }
}

test('a new form first asks Company or Person, and Company is where it starts', () => {
  stubFetch(introducers)
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  const as = within(screen.getByRole('radiogroup', { name: 'Company or person' }))
  expect(as.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Company', 'Person'])
  expect(as.getByRole('radio', { name: 'Company' })).toHaveAttribute('aria-checked', 'true')
})

test('a referrer preset opens the form on Person, with no Kind to pick, and an edit never asks', () => {
  stubFetch(introducers)
  const first = renderApp(<OrgForm open preset={{ kind: 'referrer' }} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.getByRole('radio', { name: 'Person' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Add person' })).not.toHaveTextContent(/organisation/i)
  first.unmount()
  renderApp(<OrgForm open org={org()} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.queryByRole('radiogroup', { name: 'Company or person' })).toBeNull()
})

test('Company after Person returns to the kind that was chosen', async () => {
  const user = userEvent.setup()
  stubFetch(introducers)
  renderApp(<OrgForm open preset={{ kind: 'partner' }} onClose={() => {}} onSaved={() => {}} />)
  await user.click(screen.getByRole('radio', { name: 'Person' }))
  await user.click(screen.getByRole('radio', { name: 'Company' }))
  expect(screen.getByRole('radio', { name: 'Partner' })).toHaveAttribute('aria-checked', 'true')
})

test('picking an existing contact copies them into a new referrer and leaves the contact alone', async () => {
  const { user, calls } = await newPerson({ ...searching, 'POST /api/orgs': () => org({ kind: 'referrer', status: 'identified' }) })
  await user.type(screen.getByLabelText(/^Name/), 'mar')
  const list = await screen.findByRole('listbox', { name: 'Existing contacts' })
  // Only names that match, at companies: not a note's match, a referrer's own person or an organisation.
  expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Marta Example Costa Kilns'])
  await user.click(within(list).getByRole('option'))
  expect(await screen.findByText('Also a contact at Costa Kilns')).toBeInTheDocument()
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.getByLabelText(/^Name/)).toHaveValue('Marta Example')
  expect(screen.getByLabelText('Email')).toHaveValue('marta@example.com')
  expect(screen.getByLabelText('Phone')).toHaveValue('+351 900 000 001')
  expect(screen.getByLabelText('LinkedIn')).toHaveValue('linkedin.com/in/marta-example')
  expect(screen.getByLabelText('Works at')).toHaveValue('Costa Kilns')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].key).toBe('POST /api/orgs')
  expect(writes(calls)[0].body).toMatchObject({
    kind: 'referrer', name: 'Marta Example', works_at: 'Costa Kilns',
    person: { email: 'marta@example.com', phone: '+351 900 000 001', linkedin_url: 'linkedin.com/in/marta-example' },
  })
})

test('arrows and Enter pick without saving, and typing on takes the line away', async () => {
  const { user, calls } = await newPerson(searching)
  await user.type(screen.getByLabelText(/^Name/), 'mar')
  await screen.findByRole('listbox')
  await user.keyboard('{ArrowDown}{Enter}')
  expect(await screen.findByText('Also a contact at Costa Kilns')).toBeInTheDocument()
  expect(writes(calls)).toHaveLength(0)
  await user.type(screen.getByLabelText(/^Name/), 's')
  expect(screen.queryByText(/Also a contact at/)).toBeNull()
})

test('Escape closes the list and leaves the form open', async () => {
  const onClose = vi.fn()
  const { user } = await newPerson(searching, onClose)
  await user.type(screen.getByLabelText(/^Name/), 'mar')
  await screen.findByRole('listbox')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(onClose).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalled()
})

test('a company name is not looked up among the contacts', async () => {
  const user = userEvent.setup()
  const calls = stubFetch(introducers)
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText(/^Name/), 'mar')
  await new Promise((r) => setTimeout(r, 300))
  expect(calls.some((c) => c.key.startsWith('GET /api/search'))).toBe(false)
})

test('editing tags sends them as a list, and only when they changed', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'PATCH /api/orgs/1': () => org({ tags: ['warm', 'big'] }) })
  const mine = org({ tags: ['warm'] })
  renderApp(<OrgForm open org={mine} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.getByLabelText('Tags')).toHaveValue('warm')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.getByLabelText('Tags')).toBeInTheDocument())
  expect(writes(calls)).toHaveLength(0)
  await user.type(screen.getByLabelText('Tags'), ', big,')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toEqual({ tags: ['warm', 'big'], updated_at: mine.updated_at })
})

test('a new record is created with its tags', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ ...introducers, 'POST /api/orgs': () => org() })
  renderApp(<OrgForm open onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText(/Name/), 'Acme')
  await user.type(screen.getByLabelText('Tags'), 'a, b')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(calls)).toHaveLength(1))
  expect(writes(calls)[0].body).toMatchObject({ name: 'Acme', tags: ['a', 'b'] })
})
