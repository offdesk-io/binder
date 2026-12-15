import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { suggestion } from '../../test/fixtures'
import { renderApp } from '../../test/render'
import { SuggestionsSection } from './SuggestionsSection'

test('lists the open messages under a heading with their count', () => {
  renderApp(<SuggestionsSection messages={[suggestion(), suggestion({ id: 10, text: 'Second one' })]} onChanged={() => {}} />)
  expect(screen.getByRole('heading', { name: /Suggested messages/ })).toBeInTheDocument()
  const rows = within(screen.getByRole('list', { name: 'Suggested messages' })).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[1]).toHaveTextContent('Second one')
})

test('draws nothing while loading or when there are no messages', () => {
  const { container, rerender } = renderApp(<SuggestionsSection messages={undefined} onChanged={() => {}} />)
  expect(container).toBeEmptyDOMElement()
  rerender(<SuggestionsSection messages={[]} onChanged={() => {}} />)
  expect(screen.queryByText(/Suggested messages/)).toBeNull()
})

test('says so when the list could not load', () => {
  renderApp(<SuggestionsSection messages={undefined} error={new Error('No route')} onChanged={() => {}} />)
  expect(screen.getByRole('alert')).toHaveTextContent('No route')
})
