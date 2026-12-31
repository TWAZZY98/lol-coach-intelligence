import { render, screen } from '@testing-library/react'
import type { Stat } from '@/api/types'
import { StatTable } from './parts'

const stat = (part: Partial<Stat>): Stat => ({ key: 'k', label: 'First dragon', value: null, unit: 'rate', n: 0, games: 9, ci_low: null, ci_high: null, note: null, ...part })

test('a missing value says so with its note, a measured zero is 0%', () => {
  render(<StatTable bars caption="Test" stats={[
    stat({ key: 'a', note: 'Not recorded in any analysed game.' }),
    stat({ key: 'b', label: 'First Baron', value: 0, n: 7, ci_low: 0, ci_high: 0.35 }),
  ]} />)
  const [missing, zero] = screen.getAllByRole('row').slice(1)
  expect(missing).toHaveTextContent('No data')
  expect(missing).toHaveTextContent('Not recorded in any analysed game.')
  expect(missing).toHaveTextContent('0 of 9')
  expect(missing).not.toHaveTextContent('0%')
  expect(zero).toHaveTextContent('0%')
  expect(zero).toHaveTextContent('7 of 9')
  expect(screen.getByRole('img', { name: '0%, 95% interval 0% to 35%' })).toBeInTheDocument()
})
