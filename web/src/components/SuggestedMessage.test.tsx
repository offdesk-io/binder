import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { suggestion } from '../test/fixtures'
import { renderApp, stubFetch } from '../test/render'
import { SuggestedMessage } from './SuggestedMessage'

test('shows the text, who it is for and why, and says a draft is to be read first', () => {
  renderApp(<SuggestedMessage message={suggestion({ contact_name: 'Bo', channel: 'whatsapp', reason: 'No contact in 14 days' })} onChanged={() => {}} />)
  expect(screen.getByText('Hi Bo, any news on the proposal?')).toBeInTheDocument()
  expect(screen.getByText('To Bo on Whatsapp')).toBeInTheDocument()
  expect(screen.getByText('No contact in 14 days')).toBeInTheDocument()
  expect(screen.getByText('Draft, read it before sending.')).toBeInTheDocument()
})

test('a message that is not a draft carries no warning, and the organisation is left out unless asked for', () => {
  renderApp(<SuggestedMessage message={suggestion({ draft: false })} onChanged={() => {}} />)
  expect(screen.queryByText(/read it before sending/)).toBeNull()
  expect(screen.queryByRole('link', { name: 'Acme' })).toBeNull()
})

test('names the organisation, linking to it, in a list that mixes several', () => {
  renderApp(<SuggestedMessage message={suggestion()} showOrg onChanged={() => {}} />)
  expect(screen.getByRole('link', { name: 'Acme' })).toHaveAttribute('href', '/o/acme')
})

test('Copy puts the text on the clipboard and says so', async () => {
  const user = userEvent.setup()
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  renderApp(<SuggestedMessage message={suggestion()} onChanged={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Copy the message' }))
  expect(write).toHaveBeenCalledWith('Hi Bo, any news on the proposal?')
  expect(await screen.findByRole('button', { name: 'Copy the message' })).toHaveTextContent('Copied')
})

test('Mark sent and Dismiss post the message\'s own updated_at, then tell the page to reload', async () => {
  const user = userEvent.setup()
  const m = suggestion()
  const calls = stubFetch({
    'POST /api/suggestions/9/sent': () => suggestion({ state: 'sent' }),
    'POST /api/suggestions/9/dismiss': () => suggestion({ state: 'dismissed' }),
  })
  const onChanged = vi.fn()
  renderApp(<SuggestedMessage message={m} onChanged={onChanged} />)
  await user.click(screen.getByRole('button', { name: 'Mark sent' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  await user.click(screen.getByRole('button', { name: 'Dismiss the message' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
  expect(calls.map((c) => [c.key, c.body])).toEqual([
    ['POST /api/suggestions/9/sent', { updated_at: m.updated_at }],
    ['POST /api/suggestions/9/dismiss', { updated_at: m.updated_at }],
  ])
})

test('a stale message reloads the page quietly, and any other failure is shown and keeps the message', async () => {
  const user = userEvent.setup()
  stubFetch({ 'POST /api/suggestions/9/sent': () => new Response(JSON.stringify({ detail: 'Changed since you loaded it', current: suggestion() }), { status: 409 }) })
  const onChanged = vi.fn()
  renderApp(<SuggestedMessage message={suggestion()} onChanged={onChanged} />)
  await user.click(screen.getByRole('button', { name: 'Mark sent' }))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alert')).toBeNull()

  stubFetch({ 'POST /api/suggestions/9/dismiss': () => new Response(JSON.stringify({ detail: 'Boom' }), { status: 500 }) })
  await user.click(screen.getByRole('button', { name: 'Dismiss the message' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Boom')
  expect(onChanged).toHaveBeenCalledTimes(1)
})
