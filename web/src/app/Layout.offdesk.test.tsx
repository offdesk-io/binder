import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../components/theme-provider'
import { Layout } from './Layout'
import { SessionContext } from './session'

// The header alone is under test.
vi.mock('../components/OrgForm', () => ({ OrgForm: () => null }))
vi.mock('./SearchBox', () => ({ SearchBox: () => null }))

const root = document.documentElement
const classes = () => ['light', 'dark', 'theme-offdesk'].filter((c) => root.classList.contains(c))
const show = (theme: string | null) => {
  if (theme) localStorage.setItem('binder-appearance', theme)
  render(
    <ThemeProvider>
      <SessionContext.Provider value={{ me: { name: 'Dev' } } as never}>
        <MemoryRouter><Layout /></MemoryRouter>
      </SessionContext.Provider>
    </ThemeProvider>,
  )
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const pick = async (name: string) => {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Appearance' }))
  await user.click(await screen.findByRole('menuitemradio', { name }))
}

afterEach(() => {
  localStorage.removeItem('binder-appearance')
  localStorage.removeItem('binder-marker')
  root.classList.remove('light', 'dark', 'theme-offdesk')
  delete root.dataset.marker
})

test('both OFFDESK themes set their classes and leaving them removes them', async () => {
  show('1984')
  await pick('OFFDESK light')
  expect(classes()).toEqual(['light', 'theme-offdesk'])
  await pick('OFFDESK dark')
  expect(classes()).toEqual(['dark', 'theme-offdesk'])
  await pick('Light')
  expect(classes()).toEqual(['light'])
})

test('d swaps OFFDESK light and dark', () => {
  show('offdesk')
  fireEvent.keyDown(window, { key: 'd' })
  expect(classes()).toEqual(['dark', 'theme-offdesk'])
  fireEvent.keyDown(window, { key: 'd' })
  expect(classes()).toEqual(['light', 'theme-offdesk'])
})

test('the marker switch holds one form at a time, only in OFFDESK', async () => {
  show('offdesk')
  expect(root.dataset.marker).toBe('dot')
  press('Show column status as a rule')
  expect(root.dataset.marker).toBe('rule')
  expect(localStorage.getItem('binder-marker')).toBe('rule')
  press('Show column status as a dot')
  expect(root.dataset.marker).toBe('dot')
  await pick('OFFDESK dark')
  await pick('Light')
  expect(screen.queryByRole('button', { name: /column status/ })).toBeNull()
})

test.each([[false, 'light'], [true, 'dark']])('with nothing stored under the new key, the OS (dark %s) picks the OFFDESK side', (dark, side) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('dark') && dark, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  // What the old button stored is left unread.
  localStorage.setItem('binder-theme', 'dark')
  show(null)
  expect(classes()).toEqual([side, 'theme-offdesk'])
  localStorage.removeItem('binder-theme')
  vi.unstubAllGlobals()
})

test('the Appearance menu lists System and the OFFDESK pair, then the fallbacks, with the current one marked', async () => {
  show(null)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Appearance' }))
  const items = await screen.findAllByRole('menuitemradio')
  expect(items.map((i) => i.textContent)).toEqual(['System', 'OFFDESK light', 'OFFDESK dark', 'Light', 'Dark', '1984'])
  expect(items.filter((i) => i.getAttribute('aria-checked') === 'true').map((i) => i.textContent)).toEqual(['System'])
})
