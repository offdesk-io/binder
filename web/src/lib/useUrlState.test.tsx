import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, expect, test } from 'vitest'
import { ViewRoute } from '../app/ViewRoute'
import { renderApp } from '../test/render'
import { usePathChoice, useUrlState, useUrlText, type PathChoice } from './useUrlState'

afterEach(() => localStorage.clear())

function Where() {
  const l = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <p>at {l.pathname + l.search}</p>
      <button onClick={() => navigate(-1)}>back</button>
      <button onClick={() => navigate(1)}>forward</button>
      <button onClick={() => navigate('/elsewhere')}>leave</button>
    </>
  )
}

function Filter({ push = false, remember }: { push?: boolean; remember?: string }) {
  const [v, set] = useUrlState('sort', 'name', { values: ['name', 'value'], push, remember, was: { old: 'value' } })
  return (
    <>
      <p>sort is {v}</p>
      <button onClick={() => set('value')}>by value</button>
      <button onClick={() => set('name')}>by name</button>
    </>
  )
}

test('a filter reads from the address, and the fallback reads for a missing or unknown value', () => {
  renderApp(<Filter />, '/x?sort=nonsense')
  expect(screen.getByText('sort is name')).toBeInTheDocument()
})

test('a filter change replaces the entry, and the fallback leaves the address', async () => {
  const user = userEvent.setup()
  renderApp(<><Filter /><Where /></>, '/x')
  await user.click(screen.getByRole('button', { name: 'by value' }))
  expect(screen.getByText('at /x?sort=value')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'by name' }))
  expect(screen.getByText('at /x')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'leave' }))
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(screen.getByText('at /x')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(screen.getByText('at /x')).toBeInTheDocument()
})

test('a pushed choice is a history entry, so Back and Forward step through it', async () => {
  const user = userEvent.setup()
  renderApp(<><Filter push /><Where /></>, '/x')
  await user.click(screen.getByRole('button', { name: 'by value' }))
  expect(screen.getByText('sort is value')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(screen.getByText('sort is name')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'forward' }))
  expect(screen.getByText('sort is value')).toBeInTheDocument()
})

test('the same choice again adds no entry', async () => {
  const user = userEvent.setup()
  renderApp(<><Filter push /><Where /></>, '/x')
  await user.click(screen.getByRole('button', { name: 'by value' }))
  await user.click(screen.getByRole('button', { name: 'by value' }))
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(screen.getByText('at /x')).toBeInTheDocument()
})

test('a remembered choice fills a missing param in place, and an older remembered value maps to today\'s', async () => {
  localStorage.setItem('kept.sort', 'old')
  renderApp(<><Filter remember="kept.sort" /><Where /></>, '/x?owner=none')
  expect(await screen.findByText('at /x?owner=none&sort=value')).toBeInTheDocument()
  expect(screen.getByText('sort is value')).toBeInTheDocument()
})

test('the address wins over the remembered choice, and becomes the remembered one', async () => {
  localStorage.setItem('kept.sort', 'value')
  renderApp(<Filter remember="kept.sort" />, '/x?sort=name')
  expect(screen.getByText('sort is name')).toBeInTheDocument()
  expect(localStorage.getItem('kept.sort')).toBe('name')
})

function Find() {
  const [text, set] = useUrlText()
  return <input aria-label="Find" value={text} onChange={(e) => set(e.target.value)} />
}

test('filter text goes into the address as ?q= without adding entries, and follows the address back', async () => {
  const user = userEvent.setup()
  renderApp(<><Find /><Where /></>, '/x?owner=none')
  await user.type(screen.getByRole('textbox', { name: 'Find' }), 'acme')
  expect(screen.getByRole('textbox', { name: 'Find' })).toHaveValue('acme')
  expect(screen.getByText('at /x?owner=none&q=acme')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'leave' }))
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(screen.getByRole('textbox', { name: 'Find' })).toHaveValue('acme')
  await user.clear(screen.getByRole('textbox', { name: 'Find' }))
  expect(screen.getByText('at /x?owner=none')).toBeInTheDocument()
})

test('filter text a link brings fills the box', () => {
  renderApp(<Find />, '/x?q=bolt')
  expect(screen.getByRole('textbox', { name: 'Find' })).toHaveValue('bolt')
})

const SHAPES: PathChoice<'round' | 'square'> = { base: '/shapes', values: ['round', 'square'], fallback: 'round', remember: 'kept.shape' }

function Shapes() {
  const [shape, set] = usePathChoice(SHAPES)
  return (
    <>
      <p>shape is {shape}</p>
      <button onClick={() => set('square')}>square</button>
    </>
  )
}

function shapes(path: string) {
  return renderApp(
    <>
      <Routes>
        <Route path="/shapes/:view?" element={<ViewRoute choice={SHAPES}><Shapes /></ViewRoute>} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </>,
    path,
  )
}

test('a page with no view in its path gets the remembered one written in, keeping the query', async () => {
  localStorage.setItem('kept.shape', 'square')
  shapes('/shapes?q=a')
  expect(await screen.findByText('at /shapes/square?q=a')).toBeInTheDocument()
  expect(screen.getByText('shape is square')).toBeInTheDocument()
})

test('a view the page does not have gets the fallback', async () => {
  shapes('/shapes/hexagon')
  expect(await screen.findByText('at /shapes/round')).toBeInTheDocument()
})

test('a view by link becomes the remembered one; a change of view pushes an entry and keeps the query', async () => {
  const user = userEvent.setup()
  shapes('/shapes/round?q=a')
  expect(localStorage.getItem('kept.shape')).toBe('round')
  await user.click(screen.getByRole('button', { name: 'square' }))
  expect(screen.getByText('at /shapes/square?q=a')).toBeInTheDocument()
  expect(localStorage.getItem('kept.shape')).toBe('square')
  await user.click(screen.getByRole('button', { name: 'back' }))
  expect(screen.getByText('at /shapes/round?q=a')).toBeInTheDocument()
  expect(screen.getByText('shape is round')).toBeInTheDocument()
})
