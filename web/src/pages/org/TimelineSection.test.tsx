import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { TimelineItem } from '../../api/types'
import type { Loaded } from '../../lib/useApi'
import { interaction } from '../../test/fixtures'
import { appTree, renderApp } from '../../test/render'
import { TimelineSection } from './TimelineSection'

const entries: TimelineItem[] = Array.from({ length: 7 }, (_, n) => ({
  kind: 'status',
  id: n + 1,
  org_id: 1,
  at: '2026-11-10T12:00:00+00:00',
  from_status: 'lead',
  to_status: 'contacted',
  by_email: 'ana@example.com',
}))
const loaded: Loaded<TimelineItem[]> = { data: entries, error: undefined, loading: false, reload() {}, setData() {} }

test('a limit shows the newest entries and links to the rest', () => {
  renderApp(<TimelineSection items={loaded} contacts={[]} onEdit={() => {}} limit={5} moreHref="/o/acme" />)
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
  expect(screen.getByRole('link', { name: 'Show all 7' })).toHaveAttribute('href', '/o/acme')
})

test('a status line names who made it, in full when they are on the team and by email otherwise', () => {
  const status = (id: number, by_email: string): TimelineItem => ({
    kind: 'status', id, org_id: 1, at: '2026-11-10T12:00:00+00:00', from_status: 'lead', to_status: 'contacted', by_email,
  })
  const two = [status(1, 'rui@example.com'), status(2, 'old.hand@example.com')]
  renderApp(<TimelineSection items={{ ...loaded, data: two }} contacts={[]} onEdit={() => {}} />)
  expect(screen.getByText(/^Rui$/)).toBeInTheDocument()
  expect(screen.getByText('old.hand')).toBeInTheDocument()
  expect(screen.getAllByText('Stage')).toHaveLength(2)
  expect(screen.getAllByText('Moved from Lead to Contacted')).toHaveLength(2)
})

test('without a limit every entry shows and there is no link', () => {
  renderApp(<TimelineSection items={loaded} contacts={[]} onEdit={() => {}} />)
  expect(screen.getAllByRole('listitem')).toHaveLength(7)
  expect(screen.queryByRole('link', { name: /Show all/ })).toBeNull()
})

test('an Add button in the heading row asks to add a past step', async () => {
  const onAdd = vi.fn()
  renderApp(<TimelineSection items={{ ...loaded, data: [] }} contacts={[]} onEdit={() => {}} onAdd={onAdd} />)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Add past step' }))
  expect(onAdd).toHaveBeenCalledTimes(1)
})

test('a logged step names who logged it, in full when they are on the team and by email otherwise', () => {
  const log = (id: number, by_email: string): TimelineItem => ({
    kind: 'interaction', id, org_id: 1, at: '2026-11-10T12:00:00+00:00', type: 'call', summary: `Call ${id}`, next_step: null,
    next_step_due: null, contact_ids: [], by_email,
  } as unknown as TimelineItem)
  renderApp(<TimelineSection items={{ ...loaded, data: [log(1, 'rui@example.com'), log(2, 'old.hand@example.com')] }} contacts={[]} onEdit={() => {}} />)
  expect(screen.getByText(/· Rui$|^Rui$/)).toBeInTheDocument()
  expect(screen.getByText('old.hand')).toBeInTheDocument()
})

test('a logged entry and its Edit button say how it happened, a blank one only its type', () => {
  const logged = (id: number, channel: string | null): TimelineItem => ({
    kind: 'interaction', id, org_id: 1, type: 'call', channel, at: '2026-11-10T12:00:00+00:00', happened_at: '2026-11-10T12:00:00+00:00',
    summary: 'Talked', next_step: null, next_step_due: null, contact_ids: [], by_email: 'ana@example.com',
    created_at: '', updated_at: '', updated_by: '',
  })
  renderApp(<TimelineSection items={{ ...loaded, data: [logged(1, 'video'), logged(2, null)] }} contacts={[]} onEdit={() => {}} />)
  expect(screen.getByText('Video call')).toBeInTheDocument()
  expect(screen.getByText('Call')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit Video call on 10 Nov 2026' })).toBeInTheDocument()
})

/** Notes with ids 1 to `n`, in the order drawn. */
const note = (id: number, summary = `Note ${id}`): TimelineItem =>
  ({ ...interaction({ id, summary }), kind: 'interaction', at: '2026-11-10T12:00:00+00:00', by_email: 'ana@example.com' })
const notes = (n: number) => Array.from({ length: n }, (_, i) => note(i + 1))

function offdesk(data: TimelineItem[], path = '/') {
  localStorage.setItem('binder-appearance', 'offdesk')
  return renderApp(<TimelineSection items={{ ...loaded, data }} contacts={[]} onEdit={() => {}} />, path)
}

afterEach(() => localStorage.removeItem('binder-appearance'))

test('in the OFFDESK themes the timeline shows 8 entries until asked for the rest', async () => {
  const user = userEvent.setup()
  offdesk(notes(9))
  expect(screen.getAllByRole('listitem')).toHaveLength(8)
  const button = screen.getByRole('button', { name: 'Show all' })
  await user.click(button)
  expect(screen.getAllByRole('listitem')).toHaveLength(9)
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(button).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Show less' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(8)
})

test('8 entries need no Show all', () => {
  offdesk(notes(8))
  expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull()
})

test('a link to a hidden entry opens the list and scrolls to it', async () => {
  const scrolled: string[] = []
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.id) }
  offdesk(notes(12), '/o/acme#i-11')
  await waitFor(() => expect(scrolled).toContain('i-11'))
  expect(screen.getAllByRole('listitem')).toHaveLength(12)
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

test('an entry added or edited beyond the eighth is shown', () => {
  const data = notes(9)
  const view = offdesk(data)
  const edited = data.map((i) => (i.id === 9 ? note(9, 'Changed') : i))
  view.rerender(appTree(<TimelineSection items={{ ...loaded, data: edited }} contacts={[]} onEdit={() => {}} />))
  expect(screen.getByText(/Changed/)).toBeInTheDocument()
})
