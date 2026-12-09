import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Step } from '../../api/types'
import { AT, org } from '../../test/fixtures'
import { renderApp, stubFetch } from '../../test/render'
import { PlannedSteps } from './PlannedSteps'

const step = (s: Partial<Step> = {}): Step => ({
  id: 4, org_id: 1, type: 'call', text: 'Call Bo', due: '2026-12-05', created_at: AT, updated_at: AT,
  updated_by: 'ana@example.com', start_time: null, duration_minutes: null, contact_ids: [], ...s,
})

const two = () => org({ next_step: 'Call Bo', next_step_due: '2026-12-05',
  steps: [step(), step({ id: 5, type: 'email', text: 'Send the deck', due: null })] })

test('the steps show in order, the first as the next one, each with its type and a tick', () => {
  renderApp(<PlannedSteps org={two()} onChanged={() => {}} />)
  const rows = within(screen.getByRole('list', { name: 'Planned steps' })).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent(/Call.*Next.*Call Bo/)
  expect(rows[1]).toHaveTextContent(/Email.*Planned.*Send the deck/)
  expect(screen.getByRole('checkbox', { name: 'Mark done: Send the deck' })).not.toBeChecked()
})

test('with no steps there is no list, only the add control', () => {
  renderApp(<PlannedSteps org={org()} onChanged={() => {}} />)
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.getByRole('button', { name: 'Plan a step' })).toBeInTheDocument()
})

test('a tick marks that step done against its own updated_at, then reloads', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/steps/5/done': () => org() })
  const onChanged = vi.fn()
  renderApp(<PlannedSteps org={two()} onChanged={onChanged} />)
  await user.click(screen.getByRole('checkbox', { name: 'Mark done: Send the deck' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(calls.find((c) => c.key === 'POST /api/steps/5/done')!.body).toEqual({ updated_at: AT })
})

test('a step with no words cannot be ticked', () => {
  renderApp(<PlannedSteps org={org({ steps: [step({ text: '' })] })} onChanged={() => {}} />)
  expect(screen.getByRole('checkbox', { name: 'Mark done: step' })).toBeDisabled()
  expect(screen.getByText('No words yet')).toBeInTheDocument()
})

test('adding a step sends its words, type and date, and asks for words first', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/steps': () => step({ id: 9 }) })
  const onChanged = vi.fn()
  renderApp(<PlannedSteps org={org()} onChanged={onChanged} />)
  await user.click(screen.getByRole('button', { name: 'Plan a step' }))
  await user.click(screen.getByRole('button', { name: 'Add' }))
  expect(screen.getByText('Say what is to be done.')).toBeInTheDocument()
  expect(calls).toHaveLength(0)
  await user.type(screen.getByLabelText(/New step/), '  Book the workshop ')
  await user.selectOptions(screen.getByLabelText('Type'), 'Meeting')
  await user.type(screen.getByLabelText('Due'), '2026-12-20')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(calls[0].body).toEqual({ type: 'meeting', text: 'Book the workshop', due: '2026-12-20' })
  expect(screen.queryByRole('form', { name: 'Add a step' })).toBeNull()
})

test('editing a step sends only what changed, and a save with nothing changed sends nothing', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'PATCH /api/steps/4': () => step({ due: null }) })
  const onChanged = vi.fn()
  renderApp(<PlannedSteps org={two()} onChanged={onChanged} />)
  await user.click(screen.getByRole('button', { name: 'Edit step: Call Bo' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(calls).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Edit step: Call Bo' }))
  await user.clear(screen.getByLabelText('Due'))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
  expect(calls[0].body).toEqual({ due: null, updated_at: AT })
})

test('a stale edit loads the step as it is now and says so', async () => {
  const user = userEvent.setup()
  const LATER = '2026-11-11T09:00:00.000000+00:00'
  stubFetch({
    'PATCH /api/steps/4': () => new Response(JSON.stringify({ detail: 'Changed', current: step({ text: 'Call Bo today', updated_at: LATER }) }), { status: 409 }),
  })
  renderApp(<PlannedSteps org={two()} onChanged={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Edit step: Call Bo' }))
  await user.type(screen.getByLabelText(/^Step/), ' now')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Someone changed this/)).toBeInTheDocument()
  expect(screen.getByLabelText(/^Step/)).toHaveValue('Call Bo today')
})

test('a step is deleted from its edit form, in two clicks', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'DELETE /api/steps/4': () => undefined })
  const onChanged = vi.fn()
  renderApp(<PlannedSteps org={two()} onChanged={onChanged} />)
  await user.click(screen.getByRole('button', { name: 'Edit step: Call Bo' }))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await user.click(screen.getByRole('button', { name: 'Delete this step' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(calls.map((c) => c.key)).toEqual(['DELETE /api/steps/4'])
})

test('the time and length fields show for a meeting only, the length starting at an hour', async () => {
  const user = userEvent.setup()
  stubFetch({})
  renderApp(<PlannedSteps org={org()} onChanged={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Plan a step' }))
  expect(screen.queryByLabelText('Time')).toBeNull()
  expect(screen.queryByLabelText('Length (minutes)')).toBeNull()
  await user.selectOptions(screen.getByLabelText('Type'), 'Meeting')
  expect(screen.getByLabelText('Time')).toBeInTheDocument()
  expect(screen.getByLabelText('Length (minutes)')).toHaveValue(60)
  await user.selectOptions(screen.getByLabelText('Type'), 'Call')
  expect(screen.queryByLabelText('Time')).toBeNull()
})

test('a meeting with a time is sent with its start and length', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/orgs/1/steps': () => step({ id: 9 }) })
  renderApp(<PlannedSteps org={org()} onChanged={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Plan a step' }))
  await user.type(screen.getByLabelText(/New step/), 'Workshop')
  await user.selectOptions(screen.getByLabelText('Type'), 'Meeting')
  await user.type(screen.getByLabelText('Due'), '2026-12-20')
  await user.type(screen.getByLabelText('Time'), '14:30')
  await user.clear(screen.getByLabelText('Length (minutes)'))
  await user.type(screen.getByLabelText('Length (minutes)'), '90')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toEqual({ type: 'meeting', text: 'Workshop', due: '2026-12-20', start_time: '14:30', duration_minutes: 90 })
})

test('a step with a time shows it on the list, with its end', () => {
  renderApp(<PlannedSteps org={org({ steps: [step({ type: 'meeting', start_time: '14:30', duration_minutes: 90 })] })} onChanged={() => {}} />)
  expect(screen.getByText('14:30 to 16:00')).toBeInTheDocument()
})
