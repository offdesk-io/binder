import { fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ThemeProvider } from './theme-provider'

const dark = () => document.documentElement.classList.contains('dark')

beforeEach(() => {
  localStorage.setItem('binder-appearance', 'light')
})

afterEach(() => {
  localStorage.removeItem('binder-appearance')
  document.documentElement.classList.remove('light', 'dark', 'theme-1984')
  window.history.replaceState(null, '', '/')
})

test('d on the page switches the theme and keeps it', () => {
  render(<ThemeProvider><p>Page</p></ThemeProvider>)
  expect(dark()).toBe(false)
  fireEvent.keyDown(document.body, { key: 'd' })
  expect(dark()).toBe(true)
  expect(localStorage.getItem('binder-appearance')).toBe('dark')
})

test('d on a button, a checkbox, a select or a text field leaves the theme alone', () => {
  const { getByRole } = render(
    <ThemeProvider>
      <button type="button">Save</button>
      <span role="checkbox" aria-checked="false" tabIndex={0} aria-label="Tick" />
      <select aria-label="Pick"><option>One</option></select>
      <input aria-label="Name" />
    </ThemeProvider>,
  )
  for (const el of [getByRole('button'), getByRole('checkbox'), getByRole('combobox'), getByRole('textbox')]) {
    fireEvent.keyDown(el, { key: 'd' })
  }
  expect(dark()).toBe(false)
})

test('d leaves the theme alone while a dialog or a sheet is open', () => {
  const { rerender } = render(<ThemeProvider><div data-slot="dialog-content" /></ThemeProvider>)
  fireEvent.keyDown(document.body, { key: 'd' })
  expect(dark()).toBe(false)
  rerender(<ThemeProvider><div data-slot="sheet-content" /></ThemeProvider>)
  fireEvent.keyDown(document.body, { key: 'd' })
  expect(dark()).toBe(false)
})

const retro = () => document.documentElement.classList.contains('theme-1984')

test('1984 sets both classes, and leaving it removes theme-1984', () => {
  localStorage.setItem('binder-appearance', '1984')
  render(<ThemeProvider><p>Page</p></ThemeProvider>)
  expect(dark()).toBe(true)
  expect(retro()).toBe(true)
  fireEvent.keyDown(document.body, { key: 'd' })
  expect(retro()).toBe(false)
  expect(dark()).toBe(false)
  expect(localStorage.getItem('binder-appearance')).toBe('offdesk')
})

test('?theme=1984 in the address sets and keeps it', () => {
  window.history.replaceState(null, '', '/?theme=1984')
  render(<ThemeProvider><p>Page</p></ThemeProvider>)
  expect(retro()).toBe(true)
  expect(localStorage.getItem('binder-appearance')).toBe('1984')
})

test('a choice made in another tab is taken up', () => {
  render(<ThemeProvider><p>Page</p></ThemeProvider>)
  fireEvent(window, new StorageEvent('storage', { key: 'binder-appearance', newValue: '1984', storageArea: localStorage }))
  expect(retro()).toBe(true)
})
