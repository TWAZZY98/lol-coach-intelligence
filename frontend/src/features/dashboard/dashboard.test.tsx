import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { SeriesSummary, Stat, TeamProfile, TeamSummary } from '@/api/types'
import { DashboardPage } from './DashboardPage'
import { clearFirsts, focusTeam, splitSeries } from './insights'

afterEach(() => vi.unstubAllGlobals())

const sample: TeamSummary = { id: 'sample-cinder-jackals', name: 'Cinder Jackals', is_sample: true, games: 16, wins: 9, last_match: null, leagues: [], archetype: null, saved: false }

function show(teams: TeamSummary[]) {
  const answers: Record<string, unknown> = {
    '/api/v1/teams': teams, '/api/v1/series': [], '/api/v1/reports': [], '/api/v1/champions': { champions: [] },
    '/api/v1/teams/sample-cinder-jackals/profile': { team: sample, stats: [], by_side: {}, champions: [], bans_by: [], role_flex: [], preferred_pairs: [], archetype: null, recent: [], warnings: [] },
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(answers[url.split('?')[0]!]))))
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><DashboardPage /></MemoryRouter></QueryClientProvider>)
}

test('first use leads into the demo with the sample opponent', async () => {
  show([sample])
  expect(await screen.findByRole('link', { name: 'Open profile' })).toHaveAttribute('href', '/scouting?team=sample-cinder-jackals')
  expect(screen.getByRole('link', { name: 'Set up series' })).toHaveAttribute('href', '/series?opponent=sample-cinder-jackals')
  expect(screen.getAllByText('Sample data').length).toBeGreaterThan(0)
  expect(screen.getByRole('button', { name: 'Start draft' })).toBeInTheDocument()
})

test('without sample data it offers to load it', async () => {
  show([])
  expect(await screen.findByRole('button', { name: 'Load sample data' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Open profile' })).not.toBeInTheDocument()
})

const series = (id: string, part: Partial<SeriesSummary>) => ({ id, finished: false, scheduled_for: null, games_started: 0, updated_at: '2026-01-01T00:00:00', opponent_team_id: null, ...part }) as SeriesSummary

test('the next planned opponent comes before the latest draft', () => {
  const { upcoming, recent } = splitSeries([
    series('later', { scheduled_for: '2026-02-09', opponent_team_id: 'b' }), series('soon', { scheduled_for: '2026-02-01', opponent_team_id: 'a' }),
    series('past', { scheduled_for: '2026-01-01' }), series('draft', { updated_at: '2026-01-20T00:00:00', games_started: 1, opponent_team_id: 'c' }),
  ], new Date('2026-02-01T12:00:00'))
  expect(upcoming.map((s) => s.id)).toEqual(['soon', 'later'])
  expect(recent.map((s) => s.id)).toEqual(['draft', 'past'])
  expect(focusTeam(upcoming, recent, [])).toEqual({ id: 'a', why: 'Next opponent' })
  expect(focusTeam([], recent, [])).toEqual({ id: 'c', why: 'Latest opponent' })
})

test('only first objectives with an interval clear of 50% become insights', () => {
  const stat = (key: string, value: number | null, ci_low: number | null, ci_high: number | null) => ({ key, value, ci_low, ci_high }) as Stat
  const stats = [stat('first_dragon_rate', 0.75, 0.51, 0.9), stat('first_baron_rate', 0.56, 0.33, 0.77), stat('first_blood_rate', 0.06, 0.01, 0.27), stat('first_tower_rate', null, null, null)]
  expect(clearFirsts({ stats } as TeamProfile).map((s) => s.key)).toEqual(['first_blood_rate', 'first_dragon_rate'])
})
