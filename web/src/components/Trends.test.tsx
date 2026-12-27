import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { trends } from '../test/fixtures'
import { renderApp } from '../test/render'
import { Trends } from './Trends'

const messages = () => screen.getByRole('heading', { name: 'Messages and touch points' }).closest('section') as HTMLElement

test('each line has its total in the legend and its counts on its points, and can be hidden', async () => {
  const user = userEvent.setup()
  renderApp(<Trends trends={{ data: trends(), error: undefined }} />)
  const chart = within(messages())
  expect(chart.getByRole('group', { name: 'Messages and touch points, per week' })).toBeInTheDocument()
  expect(chart.getByRole('button', { name: 'Total 4' })).toHaveAttribute('aria-pressed', 'true')
  expect(chart.getByRole('img', { name: 'Call: 2, week of 23 Nov' })).toBeInTheDocument()
  expect(chart.queryByRole('img', { name: 'Call: 0, week of 30 Nov' })).toBeNull()
  expect(chart.getByText('Top of chart: 3')).toBeInTheDocument()
  expect(chart.getByText('23 Nov')).toBeInTheDocument()
  expect(chart.getByText('(3)')).toBeInTheDocument()
  await user.click(chart.getByRole('button', { name: 'Total 4' }))
  expect(chart.getByRole('button', { name: 'Total 4' })).toHaveAttribute('aria-pressed', 'false')
  expect(chart.queryByRole('img', { name: 'Total: 3, week of 23 Nov' })).toBeNull()
  expect(chart.getByText('Top of chart: 2')).toBeInTheDocument()
})

test('the legend and the lines take the chart colours in order', () => {
  renderApp(<Trends trends={{ data: trends(), error: undefined }} />)
  const colours = (selector: string) => Array.from(messages().querySelectorAll<SVGElement>(selector)).map((l) => l.style.stroke)
  const all = [1, 2, 3, 4, 5, 6].map((n) => `var(--line-${n})`)
  expect(colours('button line')).toEqual(all)
  expect(colours('[data-slot="trend-line"]')).toEqual([...all].reverse())
})

test('a point says its line, count and week in a tip, on hover and on keyboard focus', async () => {
  const user = userEvent.setup()
  renderApp(<Trends trends={{ data: trends(), error: undefined }} />)
  const point = within(messages()).getByRole('img', { name: 'Total: 1, week of 30 Nov' })
  await user.hover(point)
  // Email has the same count that week, so its line meets the Total's there.
  expect(screen.getByRole('tooltip')).toHaveTextContent('Total: 1, week of 30 NovEmail: 1, week of 30 Nov')
  await user.unhover(point)
  expect(screen.queryByRole('tooltip')).toBeNull()
  await user.tab()
  expect(screen.getByRole('tooltip')).toBeInTheDocument()
})
