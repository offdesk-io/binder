import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import { org } from '../test/fixtures'
import { renderApp, SESSION } from '../test/render'
import { OrgCard } from './OrgCard'

const acme = org({
  id: 1, slug: 'acme', name: 'Acme', sector: 'Retail', summary: 'Sells kilns online\n\nMet them at a fair in May', next_step: 'Send the proposal', next_step_due: '2026-11-20',
  value_estimate: 12000, owner_email: 'rui@example.com',
})

test('a card shows sector, name, the summary\'s first line and the chips', () => {
  renderApp(<OrgCard org={acme} />)
  expect(screen.getByText('Retail')).toHaveAttribute('data-slot', 'sector')
  expect(screen.getByRole('link', { name: 'Acme' })).toHaveAttribute('href', '/o/acme')
  expect(screen.getByText('Sells kilns online')).toBeInTheDocument()
  expect(screen.queryByText(/fair in May/)).toBeNull()
  expect(screen.queryByText('Send the proposal')).toBeNull()
  expect(screen.queryByText(/2026|Nov/)).toBeNull()
  expect(screen.getByText('€12k')).toBeInTheDocument()
  expect(screen.getByText('R')).toHaveAttribute('title', expect.stringContaining('Handled by Rui'))
})

test('the name link carries the slug the drawer hands focus back to', () => {
  renderApp(<OrgCard org={acme} />)
  expect(screen.getByRole('link', { name: 'Acme' })).toHaveAttribute('data-org-open', 'acme')
})

test('no summary, no summary line', () => {
  renderApp(<OrgCard org={org({ summary: '  ', next_step: 'Send the proposal' })} />)
  expect(document.querySelector('[data-slot="item-card-summary"]')).toBeNull()
  expect(screen.queryByText('Send the proposal')).toBeNull()
})

test('no sector, no label', () => {
  renderApp(<OrgCard org={org({ sector: null })} />)
  expect(document.querySelector('[data-slot="sector"]')).toBeNull()
})

test('with onOpen, clicking the name opens instead of navigating', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  renderApp(<OrgCard org={acme} onOpen={onOpen} />)
  await user.click(screen.getByRole('link', { name: 'Acme' }))
  expect(onOpen).toHaveBeenCalledWith(acme)
})

test('a modified click still follows the link, so it can open in a new tab', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  renderApp(<OrgCard org={acme} onOpen={onOpen} />)
  // The card must leave the click alone so the browser follows the link; stop it there, as jsdom cannot navigate.
  let followed = false
  const follow = (e: MouseEvent) => {
    followed = !e.defaultPrevented
    e.preventDefault()
  }
  document.addEventListener('click', follow)
  await user.keyboard('{Meta>}')
  await user.click(screen.getByRole('link', { name: 'Acme' }))
  await user.keyboard('{/Meta}')
  document.removeEventListener('click', follow)
  expect(followed).toBe(true)
  expect(onOpen).not.toHaveBeenCalled()
})

test('Enter on the focused name opens it too', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  renderApp(<OrgCard org={acme} onOpen={onOpen} />)
  screen.getByRole('link', { name: 'Acme' }).focus()
  await user.keyboard('{Enter}')
  expect(onOpen).toHaveBeenCalledWith(acme)
})

test('with openOnCard, a click on the card body opens it once', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  renderApp(<OrgCard org={acme} onOpen={onOpen} openOnCard />)
  await user.click(screen.getByText('Sells kilns online'))
  expect(onOpen).toHaveBeenCalledTimes(1)
  expect(onOpen).toHaveBeenCalledWith(acme)
})

test('with openOnCard, a click on the name opens it once, not twice', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  renderApp(<OrgCard org={acme} onOpen={onOpen} openOnCard />)
  await user.click(screen.getByRole('link', { name: 'Acme' }))
  expect(onOpen).toHaveBeenCalledTimes(1)
})

test('with openOnCard, a click on the name does not follow the link as well, so Back has one step to undo', async () => {
  const user = userEvent.setup()
  function Where() {
    return <p>at {useLocation().pathname}</p>
  }
  renderApp(<><OrgCard org={acme} onOpen={() => {}} openOnCard /><Where /></>, '/leads/board')
  await user.click(screen.getByRole('link', { name: 'Acme' }))
  expect(screen.getByText('at /leads/board')).toBeInTheDocument()
})

test('with openOnCard, Enter on the name opens it once, and the card has no second interactive element', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  renderApp(<OrgCard org={acme} onOpen={onOpen} openOnCard />)
  screen.getByRole('link', { name: 'Acme' }).focus()
  await user.keyboard('{Enter}')
  expect(onOpen).toHaveBeenCalledTimes(1)
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(screen.queryByRole('button')).toBeNull()
})

test('with openOnCard, a modified click on the name still follows the link', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  renderApp(<OrgCard org={acme} onOpen={onOpen} openOnCard />)
  let followed = false
  const follow = (e: MouseEvent) => {
    followed = !e.defaultPrevented
    e.preventDefault()
  }
  document.addEventListener('click', follow)
  await user.keyboard('{Meta>}')
  await user.click(screen.getByRole('link', { name: 'Acme' }))
  await user.keyboard('{/Meta}')
  document.removeEventListener('click', follow)
  expect(followed).toBe(true)
  expect(onOpen).not.toHaveBeenCalled()
})

test('the stage tag shows unless showStatus is off', () => {
  const { unmount } = renderApp(<OrgCard org={acme} />)
  expect(screen.getByText('Lead')).toBeInTheDocument()
  unmount()
  renderApp(<OrgCard org={acme} showStatus={false} />)
  expect(screen.queryByText('Lead')).toBeNull()
})

test('the avatar takes its initials from the name on the team list, and its tooltip says Handled by', () => {
  const session = { ...SESSION, meta: { ...SESSION.meta, owners: [{ email: 'ana.silva@example.com', name: 'Ana Silva' }] } }
  renderApp(<OrgCard org={org({ owner_email: 'ana.silva@example.com' })} />, '/', session)
  expect(screen.getByText('AS')).toHaveAttribute('title', 'Handled by Ana Silva')
})

test('the eyebrow names the sector in the muted text colour, with no sector colour of its own', () => {
  renderApp(<OrgCard org={org({ sector: 'healthcare' })} />)
  const eyebrow = screen.getByText('Healthcare')
  expect(eyebrow).toHaveAttribute('data-slot', 'sector')
  expect(eyebrow.getAttribute('style')).toBeNull()
})

test('the stripe takes its colour from the stage', () => {
  const stripes = { lead: 'lead', proposal_sent: 'proposal_sent', won: 'won', lost: 'lost', mystery: 'lead' }
  for (const [status, stage] of Object.entries(stripes)) {
    const { container, unmount } = renderApp(<OrgCard org={org({ status })} />)
    expect(container.querySelector('[data-slot="item-card"]')).toHaveStyle({ '--card-accent': `var(--stage-${stage})` })
    unmount()
  }
})

const rita = org({
  kind: 'referrer', status: 'identified', name: 'Rita Example', slug: 'rita', works_at: 'Costa Kilns',
  summary: 'Knows every kiln maker\n\nSecond paragraph', sector: 'healthcare', value_estimate: 900, website: 'example.com',
  owner_email: 'rui@example.com', last_contact: new Date(Date.now() - 12 * 86_400_000).toISOString(),
  introduced: [
    { id: 2, slug: 'a', name: 'A', kind: 'lead', status: 'lead' },
    { id: 3, slug: 'b', name: 'B', kind: 'client', status: 'active' },
  ],
})

test('a referrer card has no eyebrow, and says who they introduced, the last contact and who handles them', () => {
  renderApp(<OrgCard org={rita} showStatus={false} />)
  expect(screen.queryByText(/Works at/)).toBeNull()
  expect(screen.getByRole('link', { name: 'Rita Example' })).toBeInTheDocument()
  expect(screen.getByText('Knows every kiln maker')).toHaveClass('line-clamp-2')
  expect(screen.queryByText(/Second paragraph/)).toBeNull()
  expect(screen.getByText('2 introduced')).toBeInTheDocument()
  expect(screen.getByText('12 days ago')).toBeInTheDocument()
  expect(screen.getByText('R')).toHaveAttribute('title', expect.stringContaining('Handled by Rui'))
  expect(screen.queryByText(/Healthcare|€|example\.com/)).toBeNull()
  expect(document.querySelector('[data-slot="item-card"]')!.getAttribute('style')).toContain('var(--stage-identified)')
})

test('a referrer with no workplace, introductions or contact leaves each out', () => {
  renderApp(<OrgCard org={org({ kind: 'referrer', status: 'identified' })} />)
  expect(screen.queryByText(/Works at/)).toBeNull()
  expect(screen.queryByText(/introduced/)).toBeNull()
  expect(screen.queryByText(/ago|never|today/)).toBeNull()
})
