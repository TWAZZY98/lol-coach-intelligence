import { ROLES, type Role, type TeamProfile } from '@/api/types'

type Usage = TeamProfile['champions'][number]

/** Champions played in a role, most games in that role first. */
export const poolFor = (champions: Usage[], role: Role) =>
  champions.filter((c) => (c.roles[role] ?? 0) > 0).sort((a, b) => b.roles[role]! - a.roles[role]!)

export interface PlayerPool { name: string; role: Role | null; champions: string[] }

/** Players with the champions they were recorded on. The role is the one most of those champions were played in. */
export function playersOf(champions: Usage[]): PlayerPool[] {
  const names = [...new Set(champions.flatMap((c) => c.players))]
  const players = names.map((name) => {
    const own = champions.filter((c) => c.players.includes(name))
    const count = (role: Role) => own.reduce((sum, c) => sum + (c.roles[role] ?? 0), 0)
    const best = ROLES.reduce((a, b) => (count(b) > count(a) ? b : a))
    return { name, role: count(best) ? best : null, champions: own.map((c) => c.champion_id) }
  })
  const place = (role: Role | null) => (role ? ROLES.indexOf(role) : ROLES.length)
  return players.sort((a, b) => place(a.role) - place(b.role))
}
