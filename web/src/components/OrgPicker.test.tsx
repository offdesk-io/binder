import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { org } from '../test/fixtures'
import { renderApp } from '../test/render'
import { OrgPicker } from './OrgPicker'

const ORGS = [
  org({ id: 1, name: 'zeta Labs' }),
  org({ id: 2, name: 'Acme', kind: 'client', status: 'active' }),
  org({ id: 3, name: 'Gone Co', status: 'dropped' }),
  org({ id: 4, name: 'Bolt', kind: 'partner', status: 'identified' }),
]

function picker(more: Partial<Parameters<typeof OrgPicker>[0]> = {}) {
  const props = { open: true, orgs: ORGS, onPick: vi.fn(), onClose: vi.fn(), ...more }
  renderApp(<OrgPicker {...props} />)
  return props
}

const names = () => screen.queryAllByRole('option').map((o) => o.querySelector('[data-slot=command-item-title]')?.textContent)

test('lists the organisations A to Z with their kind, leaving out a dropped one', () => {
  picker()
  expect(screen.getByRole('dialog', { name: 'Add a next step' })).toBeInTheDocument()
  expect(screen.getByRole('listbox', { name: 'Organisations' })).toBeInTheDocument()
  expect(names()).toEqual(['Acme', 'Bolt', 'zeta Labs'])
  expect(screen.getByText('Client')).toBeInTheDocument()
  expect(screen.getByText('Partner')).toBeInTheDocument()
  expect(screen.queryByText('Gone Co')).toBeNull()
})

test('the search box narrows the list by name, ignoring case, and says when nothing matches', async () => {
  const user = userEvent.setup()
  picker()
  const box = screen.getByRole('combobox', { name: 'Find an organisation' })
  await user.type(box, 'ZETA')
  expect(names()).toEqual(['zeta Labs'])
  await user.clear(box)
  await user.type(box, 'nothing here')
  expect(names()).toEqual([])
  expect(screen.getByText('No organisation matches.')).toBeInTheDocument()
})

test('choosing one passes it on', async () => {
  const user = userEvent.setup()
  const props = picker()
  await user.click(screen.getByRole('option', { name: /^Bolt/ }))
  expect(props.onPick).toHaveBeenCalledWith(ORGS[3])
})

test('the search box has focus, and the arrows and Enter pick from the list', async () => {
  const user = userEvent.setup()
  const props = picker()
  expect(screen.getByRole('combobox', { name: 'Find an organisation' })).toHaveFocus()
  expect(screen.getByRole('option', { name: /^Acme/ })).toHaveAttribute('aria-selected', 'true')
  await user.keyboard('{ArrowDown}{Enter}')
  expect(props.onPick).toHaveBeenCalledWith(ORGS[3])
})

test('says it is loading until the list is in', () => {
  picker({ orgs: undefined })
  expect(screen.getByText('Loading…')).toBeInTheDocument()
})

test('draws nothing when closed', () => {
  picker({ open: false })
  expect(screen.queryByRole('dialog')).toBeNull()
})
