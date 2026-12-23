import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../components/theme-provider'
import { Layout } from './Layout'
import { SessionContext } from './session'

// The header alone is under test.
vi.mock('../components/OrgForm', () => ({ OrgForm: () => null }))
vi.mock('./SearchBox', () => ({ SearchBox: () => null }))

afterEach(() => {
  localStorage.removeItem('binder-theme')
  document.documentElement.classList.remove('light', 'dark', 'theme-1984')
})

test('the header button reaches dark and 1984', () => {
  localStorage.setItem('binder-theme', 'light')
  render(
    <ThemeProvider>
      <SessionContext.Provider value={{ me: { name: 'Dev' } } as never}>
        <MemoryRouter><Layout /></MemoryRouter>
      </SessionContext.Provider>
    </ThemeProvider>,
  )
  const classes = () => ['dark', 'theme-1984'].filter((c) => document.documentElement.classList.contains(c))
  fireEvent.click(screen.getByRole('button', { name: 'Switch to the dark theme' }))
  expect(classes()).toEqual(['dark'])
  fireEvent.click(screen.getByRole('button', { name: 'Switch to the 1984 theme' }))
  expect(classes()).toEqual(['dark', 'theme-1984'])
  for (const name of ['OFFDESK', 'OFFDESK dark', 'light']) fireEvent.click(screen.getByRole('button', { name: `Switch to the ${name} theme` }))
  expect(classes()).toEqual([])
})
