/** Pure view logic for the draft screen. The rules themselves live in the API; nothing here decides legality. */
import { ROLES, type Champion, type GameState, type Role, type RuleSet, type SeriesState, type Side, type TeamKey, type Unavailable } from '@/api/types'
import type { Schemas } from '@/api/client'

export type Step = Schemas['DraftStep']
export type Phase = Schemas['Phase']
export type Playstyle = Schemas['Playstyle']
export type DamageType = Schemas['DamageType']
export type RulePreset = Schemas['RulePreset']

export const SIDES: Side[] = ['BLUE', 'RED']
export const SIDE_LABEL: Record<Side, string> = { BLUE: 'Blue', RED: 'Red' }
export const PHASE_LABEL: Record<Phase, string> = {
  BAN_1: 'Ban phase 1', PICK_1: 'Pick phase 1', BAN_2: 'Ban phase 2', PICK_2: 'Pick phase 2', COMPLETE: 'Draft complete',
}
export const DAMAGE_LABEL: Record<DamageType, string> = { PHYSICAL: 'Physical', MAGIC: 'Magic', MIXED: 'Mixed' }
export const DIFFICULTY_LABEL: Record<number, string> = { 1: 'Easy', 2: 'Medium', 3: 'Hard' }
export const PLAYSTYLE_LABEL: Record<Playstyle, string> = {
  ENGAGE: 'Engage', PICK: 'Pick', DIVE: 'Dive', POKE: 'Poke', SIEGE: 'Siege', PROTECT: 'Protect',
  FRONT_TO_BACK: 'Front to back', SPLIT_PUSH: 'Split push', SCALING: 'Scaling', SKIRMISH: 'Skirmish',
  ASSASSIN: 'Assassin', WOMBO: 'Wombo combo',
}
/** Same threshold the API uses to count a champion as viable in a role. */
export const VIABLE = 0.5

export const RULE_INFO: Record<RulePreset, { label: string; text: string }> = {
  FULL_FEARLESS: { label: 'Full Fearless', text: 'Every pick is locked for both teams for the rest of the series.' },
  SOFT_FEARLESS: { label: 'Soft Fearless', text: 'A pick is locked only for the team that played it.' },
  STANDARD: { label: 'Standard', text: 'Nothing carries over. Every champion is open in every game.' },
  CUSTOM: { label: 'Custom', text: 'Set the locks, resets and bans yourself.' },
}

export function describeRules(rules: RuleSet): string {
  if (rules.preset !== 'CUSTOM') return RULE_INFO[rules.preset].text
  const scope = { NONE: 'Picks do not carry over', BOTH_TEAMS: 'Picks lock for both teams', PICKING_TEAM: 'Picks lock for the team that played them' }
  return [
    scope[rules.lock_scope],
    rules.bans_carry_over && 'bans carry over',
    rules.reset_before_games?.length && `locks reset before game ${rules.reset_before_games.join(' and ')}`,
    rules.bans_per_team ? `${rules.bans_per_team} bans per team` : 'no bans',
    !rules.allow_skipped_bans && 'bans cannot be skipped',
  ].filter(Boolean).join(', ') + '.'
}

// --- timeline and slots -------------------------------------------------------------------------

export interface TimelineCell {
  step: Step
  state: 'done' | 'current' | 'upcoming'
  championId: string | null
  skipped: boolean
}

export function timeline(game: Pick<GameState, 'sequence' | 'actions' | 'current_step'>): { phase: Phase; cells: TimelineCell[] }[] {
  const groups: { phase: Phase; cells: TimelineCell[] }[] = []
  for (const step of game.sequence) {
    const action = game.actions[step.index]
    const cell: TimelineCell = {
      step, championId: action?.champion_id ?? null, skipped: !!action && action.champion_id === null,
      state: action ? 'done' : step.index === game.current_step?.index ? 'current' : 'upcoming',
    }
    const last = groups.at(-1)
    if (last?.phase === step.phase) last.cells.push(cell)
    else groups.push({ phase: step.phase, cells: [cell] })
  }
  return groups
}

export const slotsOf = (game: Pick<GameState, 'sequence' | 'actions' | 'current_step'>, side: Side, type: Step['type']) =>
  timeline(game).flatMap((g) => g.cells).filter((c) => c.step.side === side && c.step.type === type)

export const teamOn = (game: Pick<GameState, 'blue' | 'red'>, side: Side) => (side === 'BLUE' ? game.blue : game.red)
export const sideOf = (game: Pick<GameState, 'blue_team'>, team: TeamKey): Side => (game.blue_team === team ? 'BLUE' : 'RED')

export type GameStatus = 'won' | 'lost' | 'drafted' | 'live' | 'ready' | 'locked'

export function gameStatus(game: GameState): GameStatus {
  if (game.phase === 'COMPLETE') return game.winner === 'US' ? 'won' : game.winner === 'THEM' ? 'lost' : 'drafted'
  if (!game.editable) return 'locked'
  return game.actions.length ? 'live' : 'ready'
}

// --- availability ---------------------------------------------------------------------------------

export interface Availability {
  lock?: Unavailable
  /** True when the champion cannot be used for the step on turn. */
  blocked: boolean
  fearless: boolean
}

export function availability(lock: Unavailable | undefined, step: Step | null): Availability {
  if (!lock) return { blocked: false, fearless: false }
  // Soft Fearless can close a champion to one side only: that side cannot pick it, either side may still ban it.
  const blocked = lock.blocked_sides.length === 2 || (step?.type === 'PICK' && lock.blocked_sides.includes(step.side))
  return { lock, blocked, fearless: lock.reason === 'FEARLESS_PICK' || lock.reason === 'FEARLESS_BAN' }
}

export function lockText({ lock, blocked }: Availability): string | undefined {
  if (!lock) return undefined
  return blocked || lock.blocked_sides.length === 2 ? lock.message
    : `${lock.message}. Closed to ${SIDE_LABEL[lock.blocked_sides[0]].toLowerCase()} side only`
}

// --- champion filters ------------------------------------------------------------------------------

export interface Filters {
  query: string
  role: Role | null
  damage: DamageType | null
  playstyle: Playstyle | null
  difficulty: number | null
  hideUnavailable: boolean
}
export const NO_FILTERS: Filters = { query: '', role: null, damage: null, playstyle: null, difficulty: null, hideUnavailable: false }

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')

export function filterChampions(champions: Champion[], f: Filters, isBlocked: (id: string) => boolean): Champion[] {
  const query = plain(f.query)
  const starts = (c: Champion) => plain(c.name).startsWith(query)
  const found = champions.filter((c) =>
    (!query || plain(c.name).includes(query) || plain(c.id).includes(query))
    && (!f.role || (c.roles[f.role] ?? 0) >= VIABLE)
    && (!f.damage || c.damage_type === f.damage)
    && (!f.playstyle || c.playstyles.includes(f.playstyle))
    && (!f.difficulty || c.difficulty === f.difficulty)
    && !(f.hideUnavailable && isBlocked(c.id)))
  return found.sort((a, b) => (query ? Number(starts(b)) - Number(starts(a)) : 0) || a.name.localeCompare(b.name))
}

// --- roles ------------------------------------------------------------------------------------------

export const roleOf = (roles: Record<string, string | null>, champion: string) => ROLES.find((r) => roles[r] === champion)

/** Move a champion to a role; whoever holds that role takes the vacated one. */
export function swapRole(roles: Record<string, string | null>, champion: string, to: Role): Record<Role, string | null> {
  const from = roleOf(roles, champion)
  const next = Object.fromEntries(ROLES.map((r) => [r, roles[r] ?? null])) as Record<Role, string | null>
  if (from) next[from] = next[to]
  next[to] = champion
  return next
}

// --- series ------------------------------------------------------------------------------------------

/** The game to open first: the one being drafted, else the first without a result. */
export const gameToOpen = (series: SeriesState) =>
  series.games.find((g) => g.editable && g.phase !== 'COMPLETE' && g.actions.length)?.number ?? series.current_game

/** Champions locked when a game starts, grouped by the earlier game that locked them. */
export function carriedLocks(game: GameState): { game: number; locks: Unavailable[] }[] {
  const groups = new Map<number, Unavailable[]>()
  for (const lock of game.unavailable) {
    if (lock.reason !== 'FEARLESS_PICK' && lock.reason !== 'FEARLESS_BAN') continue
    groups.set(lock.game_number, [...(groups.get(lock.game_number) ?? []), lock])
  }
  return [...groups].sort(([a], [b]) => a - b).map(([number, locks]) => ({ game: number, locks }))
}

export const teamName = (series: Pick<SeriesState, 'our_name' | 'opponent_name'>, team: TeamKey) =>
  (team === 'US' ? series.our_name : series.opponent_name)

export const formatDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
