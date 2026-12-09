import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { renderApp, stubFetch } from '../test/render'
import { CalendarFeeds } from './CalendarFeeds'

const LINKS = { enabled: true, actions: 'https://binder.example.com/binder/feeds/aaa.ics', meetings: 'https://binder.example.com/binder/feeds/bbb.ics' }

test('shows the person their own actions link and the shared meetings link, and copies one', async () => {
  const user = userEvent.setup()
  stubFetch({ 'GET /api/feeds/links': () => LINKS })
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  renderApp(<CalendarFeeds />)
  expect(await screen.findByLabelText('Your actions')).toHaveValue(LINKS.actions)
  expect(screen.getByLabelText('Lead and client meetings')).toHaveValue(LINKS.meetings)
  await user.click(screen.getByRole('button', { name: 'Copy the Your actions link' }))
  expect(write).toHaveBeenCalledWith(LINKS.actions)
})

test('each link has a label and a hint above its field', async () => {
  stubFetch({ 'GET /api/feeds/links': () => LINKS })
  renderApp(<CalendarFeeds />)
  for (const [label, hint] of [['Your actions', 'Next steps on records you own'], ['Lead and client meetings', 'Shared with the team']]) {
    const field = await screen.findByLabelText(label)
    const text = screen.getByText(label)
    expect(text.tagName).toBe('LABEL')
    expect(text.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const note = screen.getByText(hint)
    expect(note.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING || field.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
})

test('shows nothing when the server has no feeds', async () => {
  stubFetch({ 'GET /api/feeds/links': () => ({ enabled: false, actions: null, meetings: null }) })
  const { container } = renderApp(<CalendarFeeds />)
  await new Promise((r) => setTimeout(r, 20))
  expect(container.querySelector('details')).toBeNull()
})
