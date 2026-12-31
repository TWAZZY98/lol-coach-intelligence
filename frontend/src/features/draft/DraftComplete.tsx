import clsx from 'clsx'
import { ArrowRight, Check } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useChampions } from '@/api/champions'
import { api } from '@/api/client'
import type { DraftEvaluation, GameState, SeriesState, Side, TeamKey } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button } from '@/components/ui'
import { Segmented } from './bits'
import { Lanes } from './Composition'
import type { useSeriesAction } from './hooks'
import { carriedLocks, RULE_INFO, SIDE_LABEL, sideOf, teamName } from './logic'

export const SIDE_OPTIONS = (['BLUE', 'RED'] as const).map((value) => ({ value, label: SIDE_LABEL[value] }))
export const keyOnBlue = (ourSide: Side): TeamKey => (ourSide === 'BLUE' ? 'US' : 'THEM')

/** After the last pick: record the result, then set up the next game. */
export function DraftComplete({ series, game, action, evaluation }:
  { series: SeriesState; game: GameState; action: ReturnType<typeof useSeriesAction>; evaluation?: DraftEvaluation }) {
  const navigate = useNavigate()
  const next = series.games.find((g) => g.number === game.number + 1)
  const record = (winner: TeamKey) => void action.run('winner', () => api.patch(`/series/${series.id}/games/${game.number}`,
    game.winner === winner ? { clear_winner: true } : { winner }))
  const over = !next || (!next.actions.length && series.finished)
  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5 [&>*]:w-full [&>*]:max-w-3xl">
      <section>
        <h2 className="font-display text-xl font-semibold">Who won game {game.number}?</h2>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {(['BLUE', 'RED'] as const).map((side) => {
            const key: TeamKey = side === 'BLUE' ? game.blue_team : game.blue_team === 'US' ? 'THEM' : 'US'
            const won = game.winner === key
            return (
              <button key={side} type="button" aria-pressed={won} disabled={!!action.pending} onClick={() => record(key)}
                className={clsx('flex h-12 items-center gap-2.5 rounded-md border px-3 text-left font-semibold transition-colors disabled:opacity-60',
                  won ? 'border-accent bg-raised' : 'border-line bg-panel hover:border-line-strong')}>
                <i aria-hidden className={clsx('h-6 w-1', side === 'BLUE' ? 'bg-blue-team' : 'bg-red-team')} />
                <span className="min-w-0 flex-1 truncate">{teamName(series, key)}</span>
                {won && <span className="flex items-center gap-1 text-xs font-medium text-good"><Check className="size-4" aria-hidden />Winner</span>}
              </button>
            )
          })}
        </div>
      </section>
      {over ? (
        <section>
          <h2 className="font-display text-xl font-semibold">{series.finished ? 'Series over' : 'Last game drafted'}</h2>
          <p className="num mt-1 text-ink-2">
            {series.finished ? `${series.our_name} ${series.score.US}, ${series.opponent_name} ${series.score.THEM}.` : 'Record the result to close the series.'}
          </p>
          <Button className="mt-3" onClick={() => void navigate(`/series?id=${series.id}`)}>See all games side by side</Button>
        </section>
      ) : next.actions.length ? (
        <section>
          <h2 className="font-display text-xl font-semibold">This draft is final</h2>
          <p className="mt-1 text-ink-2">{game.locked_reason}</p>
          <Button className="mt-3" onClick={() => void navigate(`/draft/${series.id}/${next.number}`)}>Go to game {next.number}<ArrowRight className="size-3.5" aria-hidden /></Button>
        </section>
      ) : <NextGame key={next.number} series={series} next={next} action={action} />}
      {evaluation && <Lanes data={evaluation} />}
    </div>
  )
}

function NextGame({ series, next, action }: { series: SeriesState; next: GameState; action: ReturnType<typeof useSeriesAction> }) {
  const navigate = useNavigate()
  const { name } = useChampions()
  const [ourSide, setOurSide] = useState(sideOf(next, 'US'))
  const [firstPick, setFirstPick] = useState(next.first_pick)
  const groups = carriedLocks(next)
  const total = groups.reduce((n, g) => n + g.locks.length, 0)

  async function go() {
    const changed = sideOf(next, 'US') !== ourSide || next.first_pick !== firstPick
    if (changed && !await action.run('next', () => api.patch(`/series/${series.id}/games/${next.number}`, { blue_team: keyOnBlue(ourSide), first_pick: firstPick }))) return
    void navigate(`/draft/${series.id}/${next.number}`)
  }

  return (
    <section>
      <h2 className="font-display text-xl font-semibold">Set up game {next.number}</h2>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2.5">
        <span className="flex items-center gap-2 text-[13px] text-ink-2">{series.our_name} on<Segmented label="Our side" value={ourSide} onChange={setOurSide} options={SIDE_OPTIONS} /></span>
        <span className="flex items-center gap-2 text-[13px] text-ink-2">First pick<Segmented label="First pick" value={firstPick} onChange={setFirstPick} options={SIDE_OPTIONS} /></span>
        <Button variant="primary" disabled={!!action.pending} onClick={() => void go()}>Continue to game {next.number}<ArrowRight className="size-3.5" aria-hidden /></Button>
      </div>
      <h3 className="num mt-5 text-[13px] font-semibold">{total ? `${total} champions locked in game ${next.number}` : `No champions locked in game ${next.number}`}</h3>
      <p className="text-xs text-ink-2">{RULE_INFO[series.rules.preset].label}{series.rules.preset !== 'CUSTOM' && `. ${RULE_INFO[series.rules.preset].text}`}</p>
      {groups.map((g) => (
        <div key={g.game} className="mt-2.5 flex items-start gap-3">
          <span className="num w-14 shrink-0 pt-2 text-xs text-ink-2">Game {g.game}</span>
          <ul className="flex flex-wrap gap-2">
            {g.locks.map((l) => (
              <li key={l.champion_id} title={l.message} className="flex w-[54px] flex-col items-center gap-0.5">
                <span className={clsx('border-b-2', l.blocked_sides.length === 2 ? 'border-line-strong' : l.blocked_sides[0] === 'BLUE' ? 'border-blue-team' : 'border-red-team')}><ChampionPortrait id={l.champion_id} size={40} /></span>
                <span className="w-full truncate text-center font-display text-xs text-ink-2">{name(l.champion_id)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
