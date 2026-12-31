import type { Stat, TeamProfile } from '@/api/types'
import { Panel } from '@/components/ui'
import { formatSample } from './format'
import { GoldChart } from './GoldChart'
import { BarScale, IntervalBar, StatTable, StatValue, TD, TH } from './parts'
import { StylePanel } from './StylePanel'

const FIRSTS = ['first_blood_rate', 'first_tower_rate', 'first_dragon_rate', 'first_herald_rate', 'first_baron_rate']
const EARLY = ['gold_diff_15', 'early_kill_diff_15']
const RESULTS = ['win_rate', 'lead_conversion', 'comeback_rate']
const OBJECTIVES = ['dragons_per_game', 'dragon_control', 'barons_per_game', 'heralds_per_game', 'void_grubs_per_game', 'towers_per_game']
const FIGHTS = ['teamfight_kd', 'kill_participation']
const PACE = ['avg_duration', 'kills_per_game', 'deaths_per_game']

function SidesTable({ profile, other }: { profile: TeamProfile; other?: TeamProfile }) {
  const rows = [profile, ...(other ? [other] : [])].flatMap((p) => (['BLUE', 'RED'] as const).map((side) => ({ p, side })))
  const find = (stats: Stat[] | undefined, key: string) => stats?.find((s) => s.key === key)
  return (
    <table className="w-full text-[13px]">
      <caption className="sr-only">Win rate and gold difference by map side</caption>
      <thead>
        <tr className="border-b border-line">
          <th scope="col" className={TH}>Side</th>
          <th scope="col" className="w-[36%] py-2"><BarScale /><span className="sr-only">Win rate interval</span></th>
          <th scope="col" className={`${TH} text-right`}>Win rate</th>
          <th scope="col" className={`${TH} text-right`}>Gold at 15</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ p, side }) => {
          const win = find(p.by_side[side], 'win_rate')
          const gold = find(p.by_side[side], 'gold_diff_15')
          return (
            <tr key={p.team.id + side} className="border-b border-line/60 last:border-0">
              <th scope="row" className={`${TD} text-left font-normal`}>
                <span className="flex items-center gap-2">
                  <span aria-hidden className={`h-4 w-1 rounded-sm ${side === 'BLUE' ? 'bg-blue-team' : 'bg-red-team'}`} />{side === 'BLUE' ? 'Blue' : 'Red'}
                </span>
                {other && <span className="block truncate pl-3 text-xs text-ink-3">{p.team.name}</span>}
              </th>
              <td>{win && <IntervalBar lanes={[{ stat: win, color: side === 'BLUE' ? 'var(--color-blue-team)' : 'var(--color-red-team)' }]} />}</td>
              {[win, gold].map((stat, i) => (
                <td key={i} className={`${TD} text-right`}>
                  {stat && <><StatValue stat={stat} /><span className="num block text-xs text-ink-3">n={formatSample(stat)}</span></>}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Everything the imported matches say about how a team plays the map. */
export function MacroProfile({ profile, other }: { profile: TeamProfile; other?: TeamProfile }) {
  const pick = (from: TeamProfile, keys: string[]) => keys.flatMap((key) => from.stats.find((s) => s.key === key) ?? [])
  const table = (keys: string[], caption: string, bars = false) =>
    <StatTable stats={pick(profile, keys)} other={other && pick(other, keys)} bars={bars} caption={caption} />

  return (
    <div className="space-y-4">
      {other && (
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-ink-2">
          <span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-full bg-ink" />{profile.team.name}, first value</span>
          <span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-full border-2 border-ink-2" />{other.team.name}, second value</span>
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <StylePanel key={profile.team.id} profile={profile} other={other} />
          <Panel title="Early game" flush>
            <div className="border-b border-line p-3.5"><GoldChart recent={profile.recent} team={other && profile.team.name} /></div>
            {table(EARLY, 'Early aggression')}
          </Panel>
        </div>
        <div className="space-y-4 lg:col-span-5">
          <Panel title="First objectives" flush>
            {table(FIRSTS, 'How often the team takes each first objective', true)}
            <p className="border-t border-line px-3.5 py-2 text-xs text-ink-3">Dot: measured rate. Band: 95% interval. A band across 50% means the games do not settle it.</p>
          </Panel>
          <Panel title="Winning and closing games" flush>
            {table(RESULTS, 'Win rates', true)}
            <p className="border-t border-line px-3.5 py-2 text-xs text-ink-3">For wins when ahead or behind, n counts only games in that position at 15 minutes.</p>
          </Panel>
          <Panel title="Blue and red side" flush>
            <SidesTable profile={profile} other={other} />
          </Panel>
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <Panel title="Objectives" flush>{table(OBJECTIVES, 'Objectives per game')}</Panel>
        <Panel title="Team fighting (proxy)" flush>{table(FIGHTS, 'Team-fighting proxies')}</Panel>
        <Panel title="Pace" flush>{table(PACE, 'Game length and kills')}</Panel>
      </div>
    </div>
  )
}
