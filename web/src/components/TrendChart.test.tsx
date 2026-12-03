import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { labelled, TrendChart } from './TrendChart'

test('labels every bucket when they fit, else every nth back from the newest', () => {
  expect(labelled(5, 5)).toEqual([0, 1, 2, 3, 4])
  expect(labelled(14, 5)).toEqual([1, 4, 7, 10, 13])
  expect(labelled(1, 5)).toEqual([0])
})

test('each line has its total in the legend and its counts on its points, and can be hidden', async () => {
  const user = userEvent.setup()
  render(
    <TrendChart
      title="Messages" by="week" buckets={['2026-11-23', '2026-11-30']} under={[2, 3]}
      series={[{ name: 'Total', style: 'main', values: [2, 3] }, { name: 'Call', style: 'dashed', values: [0, 1] }]}
    />,
  )
  expect(screen.getByRole('button', { name: 'Total 5' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('img', { name: 'Call: 1, week of 30 Nov' })).toBeInTheDocument()
  expect(screen.getByText('Top of chart: 3')).toBeInTheDocument()
  expect(screen.getByText('23 Nov')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Total 5' }))
  expect(screen.getByRole('button', { name: 'Total 5' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByRole('img', { name: 'Total: 3, week of 30 Nov' })).toBeNull()
  expect(screen.getByText('Top of chart: 1')).toBeInTheDocument()
})
