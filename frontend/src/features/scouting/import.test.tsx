import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { ImportResult } from '@/api/types'
import { ImportResultView } from './ImportResultView'
import { buildMatch, emptyForm, parseDuration } from './manual'

const result: ImportResult = {
  dataset_id: 'd', dataset_name: 'scrims.csv', source: 'csv', is_sample: false, imported: 2, duplicates: 1, rejected: 300,
  issues: [{ ref: 'g3', message: "unknown champion 'Aatroxx'" }, { ref: 'g5', message: 'expected 2 rows (one per team), found 1' }],
}
const show = (r: ImportResult) => render(<ImportResultView result={r} />, { wrapper: MemoryRouter })

test('lists counts and every reported issue with its place', () => {
  show(result)
  expect(screen.getByText('2 matches imported into scrims.csv')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('1 duplicate skipped, 300 matches rejected.')
  expect(screen.getByRole('row', { name: "g3 unknown champion 'Aatroxx'" })).toBeInTheDocument()
  expect(screen.getByText('The first 2 of 300 are listed.')).toBeInTheDocument()
})

test('an import of known matches does not claim success', () => {
  show({ ...result, imported: 0, duplicates: 2, rejected: 0, issues: [] })
  expect(screen.getByText(/Nothing new/)).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('manual entry sends blanks as unknown and a typed zero as zero', () => {
  const form = emptyForm()
  for (const side of ['BLUE', 'RED'] as const) {
    form.teams[side].name = side
    form.teams[side].picks = { TOP: 'a', JUNGLE: 'b', MID: 'c', ADC: 'd', SUPPORT: 'e' }
  }
  expect(buildMatch(form, 'x')).toEqual({ problem: 'Choose the winner.' })
  Object.assign(form, { winner: 'RED', blueGold: '-900' })
  form.firsts.first_dragon = 'RED'
  form.teams.BLUE.counts.dragons = '0'
  const built = buildMatch(form, 'x')
  if ('problem' in built) throw new Error(built.problem)
  const [blue, red] = built.match.teams
  expect(blue).toMatchObject({ win: false, gold_diff_15: -900, first_dragon: false, first_blood: null, objectives: { dragons: 0, barons: null } })
  expect(red).toMatchObject({ win: true, gold_diff_15: 900, first_dragon: true, first_blood: null })
})

test('game length', () => {
  expect([parseDuration('31:44'), parseDuration('31'), parseDuration('31:80'), parseDuration('x')]).toEqual([1904, 1860, undefined, undefined])
})
