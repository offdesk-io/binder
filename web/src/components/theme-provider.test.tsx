import { fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ThemeProvider } from './theme-provider'

const dark = () => document.documentElement.classList.contains('dark')

beforeEach(() => {
  localStorage.setItem('binder-theme', 'light')
})

afterEach(() => {
  localStorage.removeItem('binder-theme')
  document.documentElement.classList.remove('light', 'dark')
})

test('d on the page switches the theme and keeps it', () => {
  render(<ThemeProvider><p>Page</p></ThemeProvider>)
  expect(dark()).toBe(false)
  fireEvent.keyDown(document.body, { key: 'd' })
  expect(dark()).toBe(true)
  expect(localStorage.getItem('binder-theme')).toBe('dark')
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
