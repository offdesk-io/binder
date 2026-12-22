import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AT, contact, org, step } from '../../test/fixtures'
import { renderApp, stubFetch } from '../../test/render'
import { NextStepsSection } from './NextStepsSection'

const two = () => org({ next_step: 'Call Bo', next_step_due: '2026-12-05',
  steps: [step(), step({ id: 5, type: 'email', text: 'Send the deck', due: null })] })

const props = { onAdd: () => {}, onEdit: () => {}, onChanged: () => {} }

test('the steps show in order, the first as the next one, each with its type and a tick', () => {
  renderApp(<NextStepsSection org={two()} {...props} />)
  const rows = within(screen.getByRole('list', { name: 'Next steps' })).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent(/Call.*Next.*Call Bo/)
  expect(rows[1]).toHaveTextContent(/Email.*Planned.*Send the deck/)
  expect(screen.getByRole('checkbox', { name: 'Mark done: Send the deck' })).not.toBeChecked()
})

test('with no steps there is no list, only the empty line and the Add button', () => {
  renderApp(<NextStepsSection org={org()} {...props} />)
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.getByText('No next steps.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add next step' })).toBeInTheDocument()
})

test('Add and Edit hand over to the form', async () => {
  const user = userEvent.setup()
  const [onAdd, onEdit] = [vi.fn(), vi.fn()]
  renderApp(<NextStepsSection org={two()} {...props} onAdd={onAdd} onEdit={onEdit} />)
  await user.click(screen.getByRole('button', { name: 'Add next step' }))
  expect(onAdd).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Edit step: Send the deck' }))
  expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }))
})

test('a step shows the people it is with', () => {
  const o = org({ steps: [step({ contact_ids: [5] })] })
  renderApp(<NextStepsSection org={o} contacts={[contact()]} {...props} />)
  expect(screen.getByText(/Bo · Next/)).toBeInTheDocument()
})

test('a tick marks that step done against its own updated_at, then reloads', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'POST /api/steps/5/done': () => org() })
  const onChanged = vi.fn()
  renderApp(<NextStepsSection org={two()} {...props} onChanged={onChanged} />)
  await user.click(screen.getByRole('checkbox', { name: 'Mark done: Send the deck' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(calls.find((c) => c.key === 'POST /api/steps/5/done')!.body).toEqual({ updated_at: AT })
})

test('a stale tick reloads without an error', async () => {
  const user = userEvent.setup()
  stubFetch({ 'POST /api/steps/5/done': () => new Response(JSON.stringify({ detail: 'Changed' }), { status: 409 }) })
  const onChanged = vi.fn()
  renderApp(<NextStepsSection org={two()} {...props} onChanged={onChanged} />)
  await user.click(screen.getByRole('checkbox', { name: 'Mark done: Send the deck' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a step with no words cannot be ticked', () => {
  renderApp(<NextStepsSection org={org({ steps: [step({ text: '' })] })} {...props} />)
  expect(screen.getByRole('checkbox', { name: 'Mark done: step' })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByText('No words yet')).toBeInTheDocument()
})

test('a step with a time shows it on the list, with its end', () => {
  renderApp(<NextStepsSection org={org({ steps: [step({ type: 'meeting', start_time: '14:30', duration_minutes: 90 })] })} {...props} />)
  expect(screen.getByText('14:30 to 16:00')).toBeInTheDocument()
})

test('Drop asks first, and the second click deletes that step and reloads', async () => {
  const user = userEvent.setup()
  const calls = stubFetch({ 'DELETE /api/steps/5': () => new Response(null, { status: 204 }) })
  const onChanged = vi.fn()
  renderApp(<NextStepsSection org={two()} {...props} onChanged={onChanged} />)
  await user.click(screen.getByRole('button', { name: 'Drop step: Send the deck' }))
  expect(calls.filter((c) => c.key === 'DELETE /api/steps/5')).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Confirm drop: Send the deck' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(calls.filter((c) => c.key === 'DELETE /api/steps/5')).toHaveLength(1)
})

test('a step that is already gone reloads without an error', async () => {
  const user = userEvent.setup()
  stubFetch({ 'DELETE /api/steps/5': () => new Response(JSON.stringify({ detail: 'No step' }), { status: 404 }) })
  const onChanged = vi.fn()
  renderApp(<NextStepsSection org={two()} {...props} onChanged={onChanged} />)
  await user.click(screen.getByRole('button', { name: 'Drop step: Send the deck' }))
  await user.click(screen.getByRole('button', { name: 'Confirm drop: Send the deck' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alert')).toBeNull()
})
