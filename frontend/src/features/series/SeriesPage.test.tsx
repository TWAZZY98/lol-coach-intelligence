import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { catalogue, makeGame, makeSeries, mockApi, renderApp } from '@/features/draft/testing'
import { SeriesPage } from './SeriesPage'

const series = makeSeries([makeGame({})])
const team = { id: 'sample-cinder-jackals', name: 'Cinder Jackals', is_sample: true, games: 16, wins: 9, last_match: null, leagues: [], archetype: null, saved: false }

it('preselects the opponent from the address and sends the custom rules', async () => {
  const sent = mockApi({ '/champions': catalogue([]), '/teams': [team], '/series': [series], '/series/s1': series })
  const user = userEvent.setup()
  renderApp(<SeriesPage />, '/series?opponent=sample-cinder-jackals')
  await waitFor(() => expect(screen.getByLabelText('Opponent')).toHaveValue(team.id))
  await screen.findByText('Sample data')
  await user.click(screen.getByRole('radio', { name: /^Custom/ }))
  await user.click(within(screen.getByRole('group', { name: 'Bans per team' })).getByRole('button', { name: '3' }))
  await user.click(screen.getByLabelText('Bans carry over to later games'))
  await user.click(screen.getByRole('button', { name: 'Create and open draft' }))
  await waitFor(() => expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({
    opponent_team_id: team.id, best_of: 3, rules: { preset: 'CUSTOM', bans_per_team: 3, bans_carry_over: true },
  }))
})

it('asks before deleting a series', async () => {
  const sent = mockApi({ '/champions': catalogue([]), '/teams': [], '/series': [series], '/series/s1': series })
  const user = userEvent.setup()
  renderApp(<SeriesPage />, '/series')
  await user.click(await screen.findByRole('button', { name: 'Delete series' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(sent.some((s) => s.method === 'DELETE')).toBe(false)
  await user.click(within(dialog).getByRole('button', { name: 'Delete series' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url.endsWith('/series/s1'))).toBe(true))
})
