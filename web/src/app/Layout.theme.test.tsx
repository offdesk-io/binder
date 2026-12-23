import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { ThemeProvider } from '../components/theme-provider'
import { Layout } from './Layout'
import { SessionContext } from './session'

// The header alone is under test.
vi.mock('../components/OrgForm', () => ({ OrgForm: () => null }))
vi.mock('./SearchBox', () => ({ SearchBox: () => null }))

afterEach(() => {
  localStorage.removeItem('binder-appearance')
  document.documentElement.classList.remove('light', 'dark', 'theme-1984')
})

test('the Appearance menu reaches dark and 1984', async () => {
  localStorage.setItem('binder-appearance', 'light')
  render(
    <ThemeProvider>
      <SessionContext.Provider value={{ me: { name: 'Dev' } } as never}>
        <MemoryRouter><Layout /></MemoryRouter>
      </SessionContext.Provider>
    </ThemeProvider>,
  )
  const classes = () => ['dark', 'theme-1984'].filter((c) => document.documentElement.classList.contains(c))
  const user = userEvent.setup()
  const pick = async (name: string) => {
    await user.click(screen.getByRole('button', { name: 'Account, Dev' }))
    await user.click(await screen.findByRole('menuitemradio', { name }))
  }
  await pick('Dark')
  expect(classes()).toEqual(['dark'])
  await pick('1984')
  expect(classes()).toEqual(['dark', 'theme-1984'])
  for (const name of ['OFFDESK light', 'OFFDESK dark', 'Light']) await pick(name)
  expect(classes()).toEqual([])
})
