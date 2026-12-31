import type { Schemas } from '@/api/client'
import { ROLES, type Role, type Side } from '@/api/types'

export const FIRSTS = [
  ['first_pick', 'First pick'], ['first_blood', 'First blood'], ['first_tower', 'First tower'],
  ['first_dragon', 'First dragon'], ['first_herald', 'First Rift Herald'], ['first_baron', 'First Baron'],
] as const
export const COUNTS = [
  ['dragons', 'Dragons'], ['barons', 'Barons'], ['heralds', 'Rift Heralds'], ['void_grubs', 'Void Grubs'], ['towers', 'Towers'],
] as const

export interface SideForm {
  name: string
  picks: Record<Role, string>
  players: Record<Role, string>
  bans: string
  counts: Record<(typeof COUNTS)[number][0], string>
}
export interface ManualForm {
  date: string
  patch: string
  duration: string
  winner: Side | ''
  blueGold: string
  firsts: Record<(typeof FIRSTS)[number][0], Side | ''>
  teams: Record<Side, SideForm>
}

const perRole = () => Object.fromEntries(ROLES.map((r) => [r, ''])) as Record<Role, string>
const emptySide = (): SideForm => ({
  name: '', picks: perRole(), players: perRole(), bans: '',
  counts: Object.fromEntries(COUNTS.map(([k]) => [k, ''])) as SideForm['counts'],
})
export const emptyForm = (): ManualForm => ({
  date: '', patch: '', duration: '', winner: '', blueGold: '',
  firsts: Object.fromEntries(FIRSTS.map(([k]) => [k, ''])) as ManualForm['firsts'],
  teams: { BLUE: emptySide(), RED: emptySide() },
})

/** "31:44" or "31" (minutes) in seconds, undefined when it is neither. */
export function parseDuration(text: string) {
  const found = /^(\d{1,3})(?::([0-5]\d))?$/.exec(text.trim())
  return found ? Number(found[1]) * 60 + Number(found[2] ?? 0) : undefined
}

const whole = (text: string) => (text.trim() === '' ? null : Number(text))

/** The match to send, or what is missing. Blank optional fields are sent as null: the source does not say. */
export function buildMatch(form: ManualForm, id: string): { match: Schemas['MatchRecord'] } | { problem: string } {
  for (const side of ['BLUE', 'RED'] as const) {
    const label = side === 'BLUE' ? 'blue' : 'red'
    if (!form.teams[side].name.trim()) return { problem: `Enter the name of the ${label} team.` }
    if (ROLES.some((r) => !form.teams[side].picks[r].trim())) return { problem: `Enter all five champions of the ${label} team.` }
  }
  if (!form.winner) return { problem: 'Choose the winner.' }
  const duration = parseDuration(form.duration)
  if (form.duration.trim() && !duration) return { problem: 'Enter the game length as minutes and seconds, for example 31:44.' }

  const team = (side: Side): Schemas['MatchRecord']['teams'][number] => {
    const own = form.teams[side]
    const gold = whole(form.blueGold)
    return {
      name: own.name.trim(), side, win: form.winner === side,
      picks: ROLES.map((role) => ({ champion_id: own.picks[role].trim(), role, player: own.players[role].trim() || null })),
      bans: own.bans.split(',').map((b) => b.trim()).filter(Boolean),
      ...Object.fromEntries(FIRSTS.map(([key]) => [key, form.firsts[key] ? form.firsts[key] === side : null])),
      gold_diff_15: gold == null ? null : side === 'BLUE' ? gold : 0 - gold,
      objectives: Object.fromEntries(COUNTS.map(([key]) => [key, whole(own.counts[key])])),
    }
  }
  return { match: { external_id: id, date: form.date || null, patch: form.patch.trim() || null, duration_seconds: duration ?? null, teams: [team('BLUE'), team('RED')] } }
}
