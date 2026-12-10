import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { toLocalInput } from '../lib/format'
import { contact, interaction, step } from '../test/fixtures'
import { renderApp, stubFetch } from '../test/render'
import { fromSummary, logBody, logForm, StepModal } from './StepModal'

test('a new log defaults to now and to the preselected people', () => {
  const now = new Date(2026, 10, 12, 9, 30)
  const f = logForm(undefined, [5], now, 'call')
  expect(f).toMatchObject({ type: 'call', date: '2026-11-12', time: '09:30', contact_ids: [5], summary: '' })
})

test('logBody keeps the stored time when the time was not touched', () => {
  const i = interaction({ happened_at: '2026-11-10T09:30:12.345678+00:00' })
  const f = logForm(i)
  expect(logBody(f, i).happened_at).toBe(i.happened_at)
  const moved = { ...f, date: '2026-11-10', time: '08:00' }
  expect(logBody(moved, i).happened_at).toBe(new Date('2026-11-10T08:00').toISOString())
  expect(toLocalInput(i.happened_at)).toBe(`${f.date}T${f.time}`)
})

test('logs an interaction with the chosen people', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/interactions': () => interaction() })
  const onSaved = vi.fn()
  renderApp(<StepModal kind="past" open orgId={1} contacts={[contact()]} onClose={() => {}} onSaved={onSaved} />)
  await user.click(screen.getByRole('radio', { name: 'Meeting' }))
  await user.click(screen.getByRole('button', { name: 'Bo' }))
  await user.type(screen.getByLabelText(/What happened/), 'Kick-off')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(calls[0].body).toMatchObject({ type: 'meeting', summary: 'Kick-off', contact_ids: [5], next_step: null, next_step_due: null })
})

test('will not save without saying what happened', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({})
  renderApp(<StepModal kind="past" open orgId={1} contacts={[]} onClose={() => {}} onSaved={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Say what happened.')).toBeInTheDocument()
  expect(calls).toHaveLength(0)
})

test('editing sends only what changed', async () => {
  const user = userEvent.setup()
  const i = interaction()
  const calls = stubFetch({ 'PATCH /api/interactions/7': () => i })
  renderApp(<StepModal kind="past" open orgId={1} contacts={[]} initial={i} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText(/What happened/), '!')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ summary: 'Talked budgets!', updated_at: i.updated_at })
})

test('saving an edit with nothing changed sends nothing', async () => {
  const user = userEvent.setup()
  const i = interaction()
  const calls = stubFetch({})
  const onSaved = vi.fn()
  renderApp(<StepModal kind="past" open orgId={1} contacts={[]} initial={i} onClose={() => {}} onSaved={onSaved} />)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(calls).toHaveLength(0)
})

test('a conflict loads their version into the form and says so', async () => {
  const user = userEvent.setup()
  const i = interaction()
  const theirs = interaction({ summary: 'Their version', updated_at: '2026-11-11T08:00:00.000000+00:00' })
  stubFetch({
    'PATCH /api/interactions/7': () =>
      new Response(JSON.stringify({ detail: 'Changed', current: theirs }), { status: 409, headers: { 'Content-Type': 'application/json' } }),
  })
  renderApp(<StepModal kind="past" open orgId={1} contacts={[]} initial={i} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText(/What happened/), ' mine')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Someone changed this/)).toBeInTheDocument()
  expect(screen.getByLabelText(/What happened/)).toHaveValue('Their version')
})

test('opening a log drops people who no longer exist', async () => {
  const user = userEvent.setup()
  const i = interaction({ contact_ids: [5, 99] })
  const calls = stubFetch({ 'PATCH /api/interactions/7': () => i })
  renderApp(<StepModal kind="past" open orgId={1} contacts={[contact()]} initial={i} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.getByRole('button', { name: 'Bo' })).toHaveAttribute('aria-pressed', 'true')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ contact_ids: [5], updated_at: i.updated_at })
})

test('people are sent in id order', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/interactions': () => interaction() })
  renderApp(<StepModal kind="past" open orgId={1} contacts={[contact({ id: 9, name: 'Cy' }), contact()]} onClose={() => {}} onSaved={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Cy' }))
  await user.click(screen.getByRole('button', { name: 'Bo' }))
  await user.type(screen.getByLabelText(/What happened/), 'x')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect((calls[0].body as { contact_ids: number[] }).contact_ids).toEqual([5, 9])
})

test('a log opened before the people have loaded keeps its people', async () => {
  const user = userEvent.setup()
  const i = interaction({ contact_ids: [1] })
  const calls = stubFetch({ 'PATCH /api/interactions/7': () => i })
  renderApp(<StepModal kind="past" open orgId={1} contacts={undefined} initial={i} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText(/What happened/), '!')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ summary: 'Talked budgets!', updated_at: i.updated_at })
})

const summary = { summary: 'Agreed a pilot', type: 'meeting', happened_at: '2026-11-10T09:30:00.000000+00:00',
  next_step: 'Send the plan', next_step_due: '2026-11-20', contact_ids: [5, 99] }

test('fromSummary fills the form, keeping only known people and known types', () => {
  const f = logForm(undefined, [], new Date(2026, 10, 12, 9, 30), 'call')
  const out = fromSummary(f, summary, ['call', 'email', 'meeting', 'note'], new Set([5]))
  expect(out).toEqual({ type: 'meeting', date: toLocalInput(summary.happened_at).slice(0, 10), time: toLocalInput(summary.happened_at).slice(11), contact_ids: [5],
    summary: 'Agreed a pilot', next_step: 'Send the plan', next_step_due: '2026-11-20' })
  const odd = fromSummary(f, { ...summary, type: 'lunch', happened_at: null, next_step: null, next_step_due: null }, ['call'], undefined)
  expect(odd).toMatchObject({ type: 'call', date: f.date, time: f.time, contact_ids: [5, 99], next_step: '', next_step_due: '' })
})

test('the paste and summarise button is not drawn', () => {
  stubFetch({})
  renderApp(<StepModal kind="past" open orgId={1} contacts={[]} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.queryByRole('button', { name: 'Paste and summarise' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Next step due')).not.toBeInTheDocument()
})

test('a new step opens on the kind it is given, with a switch between the two', async () => {
  const user = userEvent.setup()
  stubFetch({})
  renderApp(<StepModal kind="next" open orgId={1} contacts={[]} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.getByRole('radio', { name: 'Next step' })).toBeChecked()
  expect(screen.getByLabelText(/What's next/)).toBeInTheDocument()
  expect(screen.getByLabelText(/^Date/)).toHaveValue('')
  expect(screen.getByLabelText('Time')).toHaveValue('')
  await user.type(screen.getByLabelText(/What's next/), 'Ring Bo')
  await user.click(screen.getByRole('radio', { name: 'Past step' }))
  // The words stay; a past step starts from today and now.
  expect(screen.getByLabelText(/What happened/)).toHaveValue('Ring Bo')
  expect(screen.getByLabelText(/^Date/)).not.toHaveValue('')
  expect(screen.getByLabelText('Time')).not.toHaveValue('')
  await user.click(screen.getByRole('radio', { name: 'Next step' }))
  expect(screen.getByLabelText(/^Date/)).toHaveValue('')
  expect(screen.getByLabelText('Time')).toHaveValue('')
})

test('editing fixes the kind and hides the switch', () => {
  stubFetch({})
  const { unmount } = renderApp(<StepModal kind="next" open orgId={1} contacts={[]} initial={interaction()} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.queryByRole('radio', { name: 'Next step' })).not.toBeInTheDocument()
  expect(screen.getByLabelText(/What happened/)).toBeInTheDocument()
  unmount()
  renderApp(<StepModal kind="past" open orgId={1} contacts={[]} initialStep={step()} onClose={() => {}} onSaved={() => {}} />)
  expect(screen.queryByRole('radio', { name: 'Past step' })).not.toBeInTheDocument()
  expect(screen.getByLabelText(/What's next/)).toHaveValue('Call Bo')
})

test('a next step needs words and nothing else, and a time needs a date', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/steps': () => step() })
  const onSaved = vi.fn()
  renderApp(<StepModal kind="next" open orgId={1} contacts={[]} onClose={() => {}} onSaved={onSaved} />)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Say what is next.')).toBeInTheDocument()
  await user.type(screen.getByLabelText(/What's next/), 'Ring Bo')
  await user.type(screen.getByLabelText('Time'), '10:30')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('A time needs a date.')).toBeInTheDocument()
  expect(calls).toHaveLength(0)
  await user.clear(screen.getByLabelText('Time'))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(calls[0].body).toEqual({ type: 'call', text: 'Ring Bo', due: null, start_time: null, contact_ids: [] })
})

test('a next step is saved with its type, people, date and time', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/steps': () => step() })
  const onSaved = vi.fn()
  renderApp(<StepModal kind="next" open orgId={1} contacts={[contact({ id: 9, name: 'Cy' }), contact()]} onClose={() => {}} onSaved={onSaved} />)
  await user.click(screen.getByRole('radio', { name: 'Meeting' }))
  await user.click(screen.getByRole('button', { name: 'Cy' }))
  await user.click(screen.getByRole('button', { name: 'Bo' }))
  await user.type(screen.getByLabelText(/^Date/), '2026-12-20')
  await user.type(screen.getByLabelText('Time'), '14:30')
  await user.type(screen.getByLabelText(/What's next/), '  Book the workshop ')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(calls[0]).toEqual({
    key: 'POST /api/orgs/1/steps',
    body: { type: 'meeting', text: 'Book the workshop', due: '2026-12-20', start_time: '14:30', contact_ids: [5, 9] },
  })
})

test('editing a next step sends only what changed and can delete it', async () => {
  const user = userEvent.setup()
  const s = step({ contact_ids: [5], due: '2026-12-05' })
  const calls = stubFetch({ 'PATCH /api/steps/4': () => s, 'DELETE /api/steps/4': () => undefined })
  const onSaved = vi.fn()
  renderApp(<StepModal kind="next" open orgId={1} contacts={[contact()]} initialStep={s} onClose={() => {}} onSaved={onSaved} />)
  expect(screen.getByRole('button', { name: 'Bo' })).toHaveAttribute('aria-pressed', 'true')
  await user.type(screen.getByLabelText('Time'), '09:15')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  expect(calls[0].body).toEqual({ start_time: '09:15', updated_at: s.updated_at })
  await user.click(screen.getByRole('button', { name: /^Delete$/ }))
  await user.click(screen.getByRole('button', { name: 'Delete this step' }))
  await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/steps/4')).toBe(true))
})

test('a conflict on a next step loads their version', async () => {
  const user = userEvent.setup()
  const s = step()
  const theirs = step({ text: 'Their words', updated_at: '2026-11-11T08:00:00.000000+00:00' })
  stubFetch({
    'PATCH /api/steps/4': () =>
      new Response(JSON.stringify({ detail: 'Changed', current: theirs }), { status: 409, headers: { 'Content-Type': 'application/json' } }),
  })
  renderApp(<StepModal kind="next" open orgId={1} contacts={[]} initialStep={s} onClose={() => {}} onSaved={() => {}} />)
  await user.type(screen.getByLabelText(/What's next/), ' mine')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Someone changed this/)).toBeInTheDocument()
  expect(screen.getByLabelText(/What's next/)).toHaveValue('Their words')
})

test('a past step takes its date and time as two fields', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/interactions': () => interaction() })
  renderApp(<StepModal kind="past" open orgId={1} contacts={[]} onClose={() => {}} onSaved={() => {}} />)
  await user.clear(screen.getByLabelText(/^Date/))
  await user.type(screen.getByLabelText(/^Date/), '2026-11-03')
  await user.clear(screen.getByLabelText('Time'))
  await user.type(screen.getByLabelText('Time'), '16:45')
  await user.type(screen.getByLabelText(/What happened/), 'Called')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect((calls[0].body as { happened_at: string }).happened_at).toBe(new Date('2026-11-03T16:45').toISOString())
})

test('a next step offers call, email, meeting and message, and a past step also offers note', async () => {
  const user = userEvent.setup()
  stubFetch({})
  renderApp(<StepModal kind="next" open orgId={1} contacts={[]} onClose={() => {}} onSaved={() => {}} />)
  for (const name of ['Call', 'Email', 'Meeting', 'Message']) expect(screen.getByRole('radio', { name })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: 'Note' })).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'Past step' }))
  await user.click(screen.getByRole('radio', { name: 'Note' }))
  await user.click(screen.getByRole('radio', { name: 'Next step' }))
  expect(screen.queryByRole('radio', { name: 'Note' })).toBeNull()
  expect(screen.getByRole('radio', { name: 'Message' })).toBeChecked()
})
