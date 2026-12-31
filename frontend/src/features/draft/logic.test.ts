import type { Champion, GameState, Unavailable } from '@/api/types'
import { availability, carriedLocks, describeRules, filterChampions, gameStatus, lockText, NO_FILTERS, slotsOf, swapRole, timeline } from './logic'
import { makeChampion, makeGame, lock } from './testing'

const never = () => false
const names = (list: Champion[]) => list.map((c) => c.name)

describe('timeline', () => {
  it('puts red first when red has first pick', () => {
    const groups = timeline(makeGame({ firstPick: 'RED' }))
    expect(groups.map((g) => g.cells.length)).toEqual([6, 6, 4, 4])
    expect(groups[0].cells.map((c) => c.step.side)).toEqual(['RED', 'BLUE', 'RED', 'BLUE', 'RED', 'BLUE'])
    expect(groups[1].cells.map((c) => c.step.side)).toEqual(['RED', 'BLUE', 'BLUE', 'RED', 'RED', 'BLUE'])
    expect(groups[0].cells[0].state).toBe('current')
  })
  it('tells a skipped ban from one still to come', () => {
    const cells = timeline(makeGame({ actions: ['Ahri', null] })).flatMap((g) => g.cells)
    expect(cells.slice(0, 4).map((c) => [c.state, c.championId, c.skipped])).toEqual([
      ['done', 'Ahri', false], ['done', null, true], ['current', null, false], ['upcoming', null, false]])
  })
  it('handles shorter formats', () => {
    expect(timeline(makeGame({ bans: 3 })).map((g) => g.phase)).toEqual(['BAN_1', 'PICK_1', 'PICK_2'])
    expect(timeline(makeGame({ bans: 0 })).flatMap((g) => g.cells)).toHaveLength(10)
    expect(slotsOf(makeGame({ bans: 0 }), 'BLUE', 'BAN')).toEqual([])
  })
})

describe('availability', () => {
  const steps = makeGame({}).sequence
  const pick = (side: 'BLUE' | 'RED') => steps.find((s) => s.type === 'PICK' && s.side === side)!
  const soft: Unavailable = { ...lock('Ahri', 'FEARLESS_PICK'), blocked_sides: ['RED'] }
  it('closes a soft Fearless champion only to the team that played it', () => {
    expect(availability(soft, pick('RED')).blocked).toBe(true)
    expect(availability(soft, pick('BLUE')).blocked).toBe(false)
    expect(availability(soft, steps[0]).blocked).toBe(false)
    expect(lockText(availability(soft, pick('BLUE')))).toContain('red side only')
  })
  it('separates a Fearless lock from a ban in this game', () => {
    expect(availability(lock('Ahri', 'FEARLESS_PICK'), steps[0])).toMatchObject({ blocked: true, fearless: true })
    expect(availability(lock('Ahri', 'BANNED'), steps[0])).toMatchObject({ blocked: true, fearless: false })
  })
})

describe('filterChampions', () => {
  const all = [
    makeChampion('KaiSa', { name: "Kai'Sa", roles: { ADC: 1 }, damage_type: 'MIXED', difficulty: 2 }),
    makeChampion('Sejuani', { roles: { JUNGLE: 1 }, damage_type: 'MAGIC', playstyles: ['ENGAGE'], difficulty: 1 }),
    makeChampion('Ahri', { roles: { MID: 1, TOP: 0.3 }, damage_type: 'MAGIC', playstyles: ['PICK'], difficulty: 2 }),
    makeChampion('Aurelion', { name: 'Aurelion Sol', roles: { MID: 1 }, damage_type: 'MAGIC' }),
  ]
  it('ignores punctuation and case, and puts names that start with the query first', () => {
    expect(names(filterChampions(all, { ...NO_FILTERS, query: 'KAIS' }, never))).toEqual(["Kai'Sa"])
    expect(names(filterChampions(all, { ...NO_FILTERS, query: 's' }, never))).toEqual(['Sejuani', 'Aurelion Sol', "Kai'Sa"])
  })
  it('combines filters and counts only real roles', () => {
    expect(names(filterChampions(all, { ...NO_FILTERS, role: 'TOP' }, never))).toEqual([])
    expect(names(filterChampions(all, { ...NO_FILTERS, damage: 'MAGIC', playstyle: 'PICK', difficulty: 2 }, never))).toEqual(['Ahri'])
  })
  it('hides unavailable champions on request', () => {
    expect(names(filterChampions(all, { ...NO_FILTERS, hideUnavailable: true }, (id) => id !== 'Ahri'))).toEqual(['Ahri'])
  })
})

it('swaps two roles and leaves the rest alone', () => {
  expect(swapRole({ TOP: 'Jax', JUNGLE: null, MID: 'Ahri', ADC: null, SUPPORT: null }, 'Jax', 'MID'))
    .toEqual({ TOP: 'Ahri', JUNGLE: null, MID: 'Jax', ADC: null, SUPPORT: null })
})

it('groups carried locks by game and leaves out this game', () => {
  const game = makeGame({ unavailable: [{ ...lock('Jax', 'FEARLESS_PICK'), game_number: 2 }, lock('Ahri', 'FEARLESS_PICK'), lock('Zed', 'BANNED')] })
  expect(carriedLocks(game).map((g) => [g.game, g.locks.map((l) => l.champion_id)])).toEqual([[1, ['Ahri']], [2, ['Jax']]])
})

it('names the state of a game', () => {
  const done: Partial<GameState> = { phase: 'COMPLETE', editable: false }
  expect(gameStatus({ ...makeGame({}), ...done, winner: 'THEM' })).toBe('lost')
  expect(gameStatus({ ...makeGame({}), ...done, winner: null })).toBe('drafted')
  expect(gameStatus({ ...makeGame({}), editable: false })).toBe('locked')
  expect(gameStatus(makeGame({ actions: ['Ahri'] }))).toBe('live')
})

it('describes custom rules in one sentence', () => {
  expect(describeRules({ preset: 'CUSTOM', lock_scope: 'PICKING_TEAM', bans_carry_over: true, reset_before_games: [3], bans_per_team: 0, allow_skipped_bans: true }))
    .toBe('Picks lock for the team that played them, bans carry over, locks reset before game 3, no bans.')
})
