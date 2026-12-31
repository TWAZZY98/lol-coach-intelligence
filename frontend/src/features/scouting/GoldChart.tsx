import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { TeamProfile } from '@/api/types'
import { formatDuration, formatGold, formatMatchDate, NO_DATA, plural } from './format'

type Match = TeamProfile['recent'][number]

function Tick({ x, y, index, matches }: { x?: number | string; y?: number | string; index?: number; matches: Match[] }) {
  const match = matches[index ?? 0]
  if (!match) return null
  return (
    <text x={x} y={Number(y) + 12} textAnchor="middle" fontSize={12} fill="var(--color-ink-3)">
      <tspan x={x} fill={match.win ? 'var(--color-ink)' : 'var(--color-ink-2)'} fontWeight={match.win ? 600 : 400}>{match.win ? 'Win' : 'Loss'}</tspan>
      <tspan x={x} dy={15}>{match.date ? formatMatchDate(match.date, true) : 'No date'}</tspan>
      {match.gold_diff_15 == null && <tspan x={x} dy={-84}>{NO_DATA}</tspan>}
    </text>
  )
}

function Tip({ active, payload }: { active?: boolean; payload?: readonly { payload: Match }[] }) {
  const match = payload?.[0]?.payload
  if (!active || !match) return null
  return (
    <div className="rounded-md border border-line-strong bg-raised px-3 py-2 text-[13px]">
      <p className="num font-semibold">{match.gold_diff_15 == null ? NO_DATA : `${formatGold(match.gold_diff_15)} gold at 15`}</p>
      <p className="text-ink-2">{match.win ? 'Win' : 'Loss'} against {match.opponent}, {match.side === 'BLUE' ? 'blue' : 'red'} side</p>
      <p className="num text-ink-2">{formatMatchDate(match.date)}, length {formatDuration(match.duration_seconds).replace(NO_DATA, 'not recorded')}</p>
    </div>
  )
}

/** Gold difference at 15 minutes for the most recent games, oldest first. Games without the value stay empty. */
export function GoldChart({ recent, team }: { recent: Match[]; team?: string }) {
  const matches = [...recent].reverse()
  if (!matches.some((m) => m.gold_diff_15 != null)) {
    return <p className="py-6 text-center text-[13px] text-ink-3">No recent game carries the gold difference at 15.</p>
  }
  const known = matches.filter((m) => m.gold_diff_15 != null)
  return (
    <figure>
      <figcaption className="text-[13px] text-ink-2">
        {team && `${team}: `}{team ? 'gold' : 'Gold'} difference at 15 in the last {plural(matches.length, 'game')}, with the result. Ahead in {known.filter((m) => m.gold_diff_15! > 0).length} of {known.length} with data.
      </figcaption>
      <div className="mt-2 h-[196px]" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={matches} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis dataKey="id" interval={0} height={36} axisLine={false} tickLine={false} tick={(p) => <Tick {...p} key={p.index} matches={matches} />} />
            <YAxis width={52} axisLine={false} tickLine={false} tickCount={5} tickFormatter={(v: number) => formatGold(v)} tick={{ fontSize: 12, fill: 'var(--color-ink-3)' }} />
            <ReferenceLine y={0} stroke="var(--color-line-strong)" />
            <Tooltip content={<Tip />} cursor={{ fill: 'var(--color-raised)', stroke: 'none' }} isAnimationActive={false} />
            <Bar dataKey="gold_diff_15" maxBarSize={22} radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {matches.map((m) => <Cell key={m.id} fill={(m.gold_diff_15 ?? 0) >= 0 ? 'var(--color-good)' : 'var(--color-ink-3)'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Gold difference at 15 by game</caption>
        <tbody>{matches.map((m) => <tr key={m.id}><th scope="row">{formatMatchDate(m.date)} against {m.opponent}</th><td>{m.win ? 'Win' : 'Loss'}</td><td>{formatGold(m.gold_diff_15)}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}
