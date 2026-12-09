import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { renderApp, stubFetch } from '../test/render'
import { CalendarFeeds } from './CalendarFeeds'

const LINKS = { enabled: true, actions: 'https://binder.example.com/feeds/aaa.ics', meetings: 'https://binder.example.com/feeds/bbb.ics' }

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

test('shows nothing when the server has no feeds', async () => {
  stubFetch({ 'GET /api/feeds/links': () => ({ enabled: false, actions: null, meetings: null }) })
  const { container } = renderApp(<CalendarFeeds />)
  await new Promise((r) => setTimeout(r, 20))
  expect(container.querySelector('details')).toBeNull()
})
