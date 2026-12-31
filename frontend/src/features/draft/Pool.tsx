import clsx from 'clsx'
import { Lock } from 'lucide-react'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, type GameState, type PoolOutlook, type SeriesState } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Empty, ErrorState, Loading, Tag } from '@/components/ui'
import { Tip } from './bits'
import { usePool } from './hooks'
import { sideOf, teamOn } from './logic'

export function Pool({ series, game }: { series: SeriesState; game: GameState }) {
  const { data, isPending, error, refetch } = usePool(series, game.number)
  if (isPending) return <Loading label="Counting the pool" />
  if (!data) return <ErrorState error={error} retry={() => void refetch()} />
  const theirs = data[sideOf(game, 'THEM') === 'BLUE' ? 'blue' : 'red']
  return (
    <div className="flex flex-col divide-y divide-line [&>*]:px-3 [&>*]:py-3">
      <section>
        <h3 className="text-[13px] font-semibold">Champions left by role</h3>
        <p className="mb-2 text-xs text-ink-2">
          {data.locked_total ? `${data.locked_total} locked by earlier games. This game's bans and picks are not counted.` : 'Nothing is locked by earlier games.'}
        </p>
        <RoleTable data={data} game={game} />
      </section>
      {data.insights.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-[13px] font-semibold">Running short</h3>
          <ul className="flex flex-col gap-1.5 text-[13px] leading-snug">{data.insights.map((i) => <li key={i} className="border-l-2 border-warn pl-2.5">{i}</li>)}</ul>
        </section>
      )}
      <section>
        <h3 className="mb-2 text-[13px] font-semibold">Known picks of {series.opponent_name}</h3>
        {theirs.some((r) => r.known_left !== null) ? <Known roles={theirs} /> : <Empty>Link a scouted opponent to see which of their picks are still open.</Empty>}
      </section>
    </div>
  )
}

function RoleTable({ data, game }: { data: PoolOutlook; game: GameState }) {
  return (
    <table className="num w-full text-xs">
      <thead><tr className="text-ink-3">
        <th className="sr-only">Role</th>
        {(['BLUE', 'RED'] as const).map((s) => <th key={s} className="pb-1 text-left font-normal"><i aria-hidden className={clsx('mr-1.5 inline-block h-2.5 w-1', s === 'BLUE' ? 'bg-blue-team' : 'bg-red-team')} />{teamOn(game, s).name}</th>)}
      </tr></thead>
      <tbody>
        {data.blue.map((b, i) => (
          <tr key={b.role}>
            <th scope="row" className="h-6 w-14 text-left font-normal text-ink-2">{ROLE_LABEL[b.role]}</th>
            {[b, data.red[i]].map((r, k) => (
              <td key={k} className="pr-3">
                <span className="flex items-center gap-2">
                  <span className="w-14"><b className="font-semibold">{r.viable_left}</b> <span className="text-ink-3">of {r.viable_total}</span></span>
                  <span aria-hidden className="h-1.5 flex-1 bg-line"><i className="block h-full bg-ink-2" style={{ width: `${(100 * r.viable_left) / Math.max(1, r.viable_total)}%` }} /></span>
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const PRESSURE = { high: { tone: 'warn', label: 'Nearly out' }, medium: { tone: 'warn', label: 'Thinning' }, low: { tone: 'neutral', label: 'Comfortable' }, unknown: { tone: 'neutral', label: 'No data' } } as const

function Known({ roles }: { roles: PoolOutlook['blue'] }) {
  const { name } = useChampions()
  return (
    <ul className="flex flex-col gap-2.5">
      {roles.map((r) => {
        const pressure = PRESSURE[r.pressure as keyof typeof PRESSURE] ?? PRESSURE.unknown
        return (
          <li key={r.role}>
            <div className="num mb-1 flex items-center gap-2 text-xs">
              <span className="font-medium">{ROLE_LABEL[r.role]}</span><span className="text-ink-2">{r.known_left} open, times picked below</span>
              <span className="ml-auto"><Tag tone={pressure.tone}>{pressure.label}</Tag></span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {r.known.map((k) => {
                const text = `${name(k.champion_id)}: picked ${k.picks} times, won ${k.wins}. ${k.available ? 'Open' : 'Locked by an earlier game'}`
                return (
                  <Tip key={k.champion_id} text={text}>
                    <button type="button" aria-label={text} className="flex cursor-default flex-col items-center rounded-sm">
                      <ChampionPortrait id={k.champion_id} size={32} dimmed={!k.available} />
                      <span aria-hidden className="num flex h-4 items-center text-xs text-ink-2">{k.available ? k.picks : <Lock className="size-3" />}</span>
                    </button>
                  </Tip>
                )
              })}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
