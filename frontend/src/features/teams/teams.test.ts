import type { TeamProfile, TeamSummary } from '@/api/types'
import { placeTeams } from './map'
import { playersOf } from './pool'
import { sortTeams } from './TeamsPage'

test('teams without a value stay last in both directions', () => {
  const teams = [['a', '2026-01-01'], ['b', null], ['c', '2026-02-01']].map(([name, last_match]) => ({ name, last_match }) as TeamSummary)
  expect(sortTeams(teams, 'last', false).map((t) => t.name)).toEqual(['a', 'c', 'b'])
  expect(sortTeams(teams, 'last', true).map((t) => t.name)).toEqual(['c', 'a', 'b'])
})

test('map points stay inside and crowded points lose their label instead of overlapping', () => {
  const point = (i: number, x: number, y: number) => ({ team_id: `${i}`, team_name: `Long team name ${i}`, x, y, cluster: 0 })
  const placed = placeTeams([point(0, -5, 0), point(1, 5, 3), ...Array.from({ length: 12 }, (_, i) => point(i + 2, i / 50, 0))], 460, 300)
  for (const p of placed) {
    expect(p.left).toBeGreaterThan(0); expect(p.left).toBeLessThan(460)
    expect(p.top).toBeGreaterThan(0); expect(p.top).toBeLessThan(300)
  }
  expect(placed[0]!.label).not.toBeNull()
  expect(placed.some((p) => p.label === null)).toBe(true)
})

test('players get the role most of their champions were played in', () => {
  const use = (champion_id: string, roles: object, players: string[]) => ({ champion_id, roles, players })
  const champions = [use('Ahri', { MID: 3 }, ['Ann']), use('Vi', { JUNGLE: 2 }, ['Bo']), use('Ekko', { MID: 1 }, ['Ann'])] as unknown as TeamProfile['champions']
  expect(playersOf(champions)).toEqual([{ name: 'Bo', role: 'JUNGLE', champions: ['Vi'] }, { name: 'Ann', role: 'MID', champions: ['Ahri', 'Ekko'] }])
})
