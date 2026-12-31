/** Fixtures and a render helper for the tests of the draft and series screens. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import type { Champion, GameState, SeriesState, Side, TeamDraft, Unavailable } from '@/api/types'
import type { Step } from './logic'
import { TipProvider } from './bits'

export const makeChampion = (id: string, patch: Partial<Champion> = {}): Champion => ({
  id, name: id, image_url: `/${id}.png`, splash_url: '', curated: true, roles: { MID: 1 }, primary_role: 'MID', secondary_roles: [],
  damage_type: 'MAGIC', playstyles: [], difficulty: 1, ratings: null, synergies: [], counters: [], strong_against: [], riot: null, ...patch,
})

const PHASES = [['BAN_1', 'BAN', '121212', 3], ['PICK_1', 'PICK', '122112', 0], ['BAN_2', 'BAN', '2121', 5], ['PICK_2', 'PICK', '2112', 0]] as const

function sequence(first: Side, bans: number): Step[] {
  const other: Side = first === 'BLUE' ? 'RED' : 'BLUE'
  const steps: Step[] = []
  for (const [phase, type, order, needs] of PHASES) {
    if (bans < needs) continue
    for (const who of order) {
      const side = who === '1' ? first : other
      steps.push({ index: steps.length, phase, type, side, slot: steps.filter((s) => s.side === side && s.type === type).length })
    }
  }
  return steps
}

export const lock = (id: string, reason: Unavailable['reason']): Unavailable => ({
  champion_id: id, reason, blocked_sides: ['BLUE', 'RED'], game_number: 1, by_team: 'THEM',
  message: reason === 'BANNED' ? 'Banned this game by Cinder Jackals' : 'Played in game 1 by Cinder Jackals',
})

export function makeGame({ firstPick = 'BLUE', bans = 5, actions = [], unavailable = [] }:
  { firstPick?: Side; bans?: number; actions?: (string | null)[]; unavailable?: Unavailable[] }): GameState {
  const steps = sequence(firstPick, bans)
  const done = actions.map((champion_id, step) => ({ step, type: steps[step].type, side: steps[step].side, champion_id }))
  const team = (side: Side): TeamDraft => ({
    side, team: side === 'BLUE' ? 'US' : 'THEM', name: side === 'BLUE' ? 'Our team' : 'Cinder Jackals', bans: Array(bans).fill(null),
    picks: Array(5).fill(null), roles: { TOP: null, JUNGLE: null, MID: null, ADC: null, SUPPORT: null }, roles_manual: false,
  })
  return {
    number: 1, blue_team: 'US', first_pick: firstPick, blue: team('BLUE'), red: team('RED'), actions: done, sequence: steps,
    current_step: steps[actions.length] ?? null, phase: steps[actions.length]?.phase ?? 'COMPLETE', can_undo: actions.length > 0, can_redo: false,
    editable: true, locked_reason: null, winner: null, notes: '', unavailable,
  }
}

export const makeSeries = (games: GameState[]): SeriesState => ({
  id: 's1', name: 'Test series', best_of: 3, our_name: 'Our team', opponent_name: 'Cinder Jackals', opponent_team_id: null, scheduled_for: null,
  rules: { preset: 'FULL_FEARLESS', lock_scope: 'BOTH_TEAMS', bans_carry_over: false, reset_before_games: [], bans_per_team: 5, allow_skipped_bans: true },
  current_game: 1, games_started: 1, score: { US: 0, THEM: 0 }, finished: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', games,
})

/** Answers GET requests from a map of path endings and records everything that was sent. */
export function mockApi(routes: Record<string, unknown>) {
  const sent: { method: string; url: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    sent.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(init.body as string) : undefined })
    const path = url.split('?')[0]
    const key = Object.keys(routes).find((k) => path.endsWith(k))
    const answer = key ? routes[key] : undefined
    return answer instanceof Response ? answer.clone() : new Response(JSON.stringify(answer ?? { message: `No mock for ${path}` }), { status: key ? 200 : 404 })
  }))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  return sent
}

export const catalogue = (champions: Champion[]) => ({ champions, ddragon_version: null, synced_at: null, uncurated: [], curated_note: '' })

export function renderApp(ui: ReactNode, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><TipProvider>{ui}</TipProvider></MemoryRouter></QueryClientProvider>)
}
