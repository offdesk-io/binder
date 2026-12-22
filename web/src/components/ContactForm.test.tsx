import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { contact } from '../test/fixtures'
import { renderApp, stubFetch } from '../test/render'
import { ContactForm, contactBody, contactForm } from './ContactForm'

test('contactBody: empty is null, no relationship is null', () => {
  const f = { ...contactForm(), name: ' Bo ', email: '', relationship: '' }
  expect(contactBody(f)).toMatchObject({ name: 'Bo', email: null, relationship: null, is_primary: false })
})

test('adds a person to the organisation', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/contacts': () => contact() })
  const onSaved = vi.fn()
  renderApp(<ContactForm open orgId={1} onClose={() => {}} onSaved={onSaved} />)
  await user.type(screen.getByLabelText(/^Name/), 'Bo')
  await user.click(screen.getByRole('radio', { name: 'Warm' }))
  await user.click(screen.getByRole('checkbox', { name: 'Who to talk to' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(calls[0].body).toMatchObject({ name: 'Bo', relationship: 'warm', is_primary: true })
})

test('an edit sends only what changed', async () => {
  const user = userEvent.setup()
  const bo = contact({ role: 'CEO' })
  const calls = stubFetch({ 'PATCH /api/contacts/5': () => bo })
  renderApp(<ContactForm open orgId={1} contact={bo} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText('Phone'), '0113')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ phone: '0113', updated_at: bo.updated_at })
})

test('a conflict loads their version into the form and says so', async () => {
  const user = userEvent.setup()
  const bo = contact()
  const theirs = contact({ role: 'CTO', updated_at: '2026-11-11T08:00:00.000000+00:00' })
  stubFetch({
    'PATCH /api/contacts/5': () =>
      new Response(JSON.stringify({ detail: 'Changed', current: theirs }), { status: 409, headers: { 'Content-Type': 'application/json' } }),
  })
  renderApp(<ContactForm open orgId={1} contact={bo} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText('Phone'), '0113')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Someone changed this/)).toBeInTheDocument()
  expect(screen.getByLabelText('Role')).toHaveValue('CTO')
  expect(screen.getByLabelText('Phone')).toHaveValue('')
})

test('the postal address is on the form, and an edit sends it alone', async () => {
  const user = userEvent.setup()
  const bo = contact()
  const calls = stubFetch({ 'PATCH /api/contacts/5': () => bo })
  renderApp(<ContactForm open orgId={1} contact={bo} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText('Postal address'), '1 Example Street{Enter}Porto')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ postal_address: '1 Example Street\nPorto', updated_at: bo.updated_at })
})

test('a new person starts unstarred with no address', () => {
  expect(contactBody(contactForm())).toMatchObject({ connector: false, postal_address: null })
})

test('the preferred channel is a select from the meta list, and an edit sends it alone when only it changed', async () => {
  const user = userEvent.setup()
  const bo = contact()
  const calls = stubFetch({ 'PATCH /api/contacts/5': () => bo })
  renderApp(<ContactForm open orgId={1} contact={bo} onClose={() => {}} onSaved={() => {}} />)
  const select = screen.getByLabelText('Preferred channel')
  expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual(
    ['Not sure', 'WhatsApp', 'Email', 'LinkedIn', 'Phone'])
  await user.selectOptions(select, 'whatsapp')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ preferred_channel: 'whatsapp', updated_at: bo.updated_at })
})

test('Preferred language is a select over meta\'s languages and saves on its own', async () => {
  const user = userEvent.setup()
  const bo = contact()
  const calls = stubFetch({ 'PATCH /api/contacts/5': () => bo })
  renderApp(<ContactForm open orgId={1} contact={bo} onClose={() => {}} onSaved={() => {}} />)
  const select = screen.getByLabelText('Preferred language')
  expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual(
    ['Not sure', 'Portuguese', 'English', 'French'])
  await user.selectOptions(select, 'pt')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ preferred_language: 'pt', updated_at: bo.updated_at })
})
