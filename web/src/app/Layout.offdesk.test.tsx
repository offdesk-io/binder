import { fireEvent, render, screen } from '@testing-library/react'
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
const show = (theme: string) => {
  localStorage.setItem('binder-theme', theme)
  render(
    <ThemeProvider>
      <SessionContext.Provider value={{ me: { name: 'Dev' } } as never}>
        <MemoryRouter><Layout /></MemoryRouter>
      </SessionContext.Provider>
    </ThemeProvider>,
  )
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

afterEach(() => {
  localStorage.removeItem('binder-theme')
  localStorage.removeItem('binder-marker')
  root.classList.remove('light', 'dark', 'theme-offdesk')
  delete root.dataset.marker
})

test('both OFFDESK themes set their classes and leaving them removes them', () => {
  show('1984')
  press('Switch to the OFFDESK theme')
  expect(classes()).toEqual(['light', 'theme-offdesk'])
  press('Switch to the OFFDESK dark theme')
  expect(classes()).toEqual(['dark', 'theme-offdesk'])
  press('Switch to the light theme')
  expect(classes()).toEqual(['light'])
})

test('d swaps OFFDESK light and dark', () => {
  show('offdesk')
  fireEvent.keyDown(window, { key: 'd' })
  expect(classes()).toEqual(['dark', 'theme-offdesk'])
  fireEvent.keyDown(window, { key: 'd' })
  expect(classes()).toEqual(['light', 'theme-offdesk'])
})

test('the marker switch holds one form at a time, only in OFFDESK', () => {
  show('offdesk')
  expect(root.dataset.marker).toBe('dot')
  press('Show column status as a rule')
  expect(root.dataset.marker).toBe('rule')
  expect(localStorage.getItem('binder-marker')).toBe('rule')
  press('Show column status as a dot')
  expect(root.dataset.marker).toBe('dot')
  press('Switch to the OFFDESK dark theme')
  press('Switch to the light theme')
  expect(screen.queryByRole('button', { name: /column status/ })).toBeNull()
})
