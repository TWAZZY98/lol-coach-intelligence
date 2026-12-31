import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowRight, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useChampions } from '@/api/champions'
import { api } from '@/api/client'
import { ROLE_LABEL, ROLES, type GameState, type SeriesState, type Side } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button, ErrorState, Loading, Panel, SampleTag, Tag } from '@/components/ui'
import { ConfirmDialog } from '@/features/draft/bits'
import { useSeries, useTeams } from '@/features/draft/hooks'
import { carriedLocks, describeRules, formatDate, gameStatus, gameToOpen, RULE_INFO, slotsOf, teamName, teamOn } from '@/features/draft/logic'
import { Slash } from '@/features/draft/TurnBar'

export function SeriesOverview({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const { data: series, isPending, error, refetch } = useSeries(id)
  const teams = useTeams()
  const [confirming, setConfirming] = useState(false)
  const remove = useMutation({
    mutationFn: () => api.delete(`/series/${id}`),
    onSuccess: async () => {
      setConfirming(false)
      onDeleted()
      client.removeQueries({ queryKey: ['draft-intel', id] })
      await client.invalidateQueries({ queryKey: ['series'], exact: true })
    },
  })
  if (isPending) return <Loading label="Opening the series" />
  if (!series) return <ErrorState error={error} retry={() => void refetch()} />
  const sample = teams.data?.find((t) => t.id === series.opponent_team_id)?.is_sample

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-xl leading-tight font-semibold">{series.name}</h2>
            <p className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
              Best of {series.best_of}{series.scheduled_for && `, ${formatDate(series.scheduled_for)}`}{sample && <SampleTag />}
            </p>
          </div>
          <div className="num flex items-center gap-2.5">
            <span className="text-ink-2">{series.our_name}</span>
            <b className="font-display text-2xl leading-none font-semibold">{series.score.US} : {series.score.THEM}</b>
            <span className="text-ink-2">{series.opponent_name}</span>
          </div>
          <div className="flex gap-2">
            <Button variant="danger" aria-label="Delete series" onClick={() => setConfirming(true)}><Trash2 className="size-3.5" aria-hidden />Delete</Button>
            <Button variant="primary" onClick={() => void navigate(`/draft/${series.id}/${gameToOpen(series)}`)}>
              {series.finished ? 'Review drafts' : `Open game ${gameToOpen(series)}`}<ArrowRight className="size-3.5" aria-hidden />
            </Button>
          </div>
        </div>
        <p className="mt-2.5 border-t border-line pt-2.5 text-xs text-ink-2"><b className="font-semibold text-ink">{RULE_INFO[series.rules.preset].label}.</b> {describeRules(series.rules)}</p>
      </Panel>

      <div className="overflow-x-auto">
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${series.games.length}, minmax(212px, 1fr))` }}>
          {series.games.map((g) => <GameCard key={g.number} series={series} game={g} />)}
        </div>
      </div>

      <ConfirmDialog open={confirming} title="Delete this series?" confirm="Delete series" pending={remove.isPending} onClose={() => { setConfirming(false); remove.reset() }} onConfirm={() => remove.mutate()}>
        "{series.name}" and its {series.games_started} drafted {series.games_started === 1 ? 'game' : 'games'} will be gone for good.
        {remove.error && <span role="alert" className="mt-2 block text-warn">{remove.error.message}</span>}
      </ConfirmDialog>
    </div>
  )
}

function GameCard({ series, game }: { series: SeriesState; game: GameState }) {
  const { name } = useChampions()
  const status = gameStatus(game)
  const locks = carriedLocks(game)
  const total = locks.reduce((n, g) => n + g.locks.length, 0)
  return (
    <section aria-label={`Game ${game.number}`} className="flex flex-col rounded-lg border border-line bg-panel">
      <header className="flex h-10 items-center justify-between gap-2 border-b border-line px-3">
        <h3><Link to={`/draft/${series.id}/${game.number}`} className="text-[13px] font-semibold hover:underline">Game {game.number}</Link></h3>
        {game.winner ? <span className="truncate text-xs text-ink-2"><b className="font-semibold text-ink">{teamName(series, game.winner)}</b> won</span>
          : <Tag tone={status === 'drafted' ? 'warn' : 'neutral'}>{{ drafted: 'No result', live: 'Drafting', ready: 'Ready', locked: 'Not open', won: '', lost: '' }[status]}</Tag>}
      </header>
      <div className="grid grid-cols-2 gap-x-2 px-3 py-2.5">
        {(['BLUE', 'RED'] as const).map((side) => <TeamHead key={side} side={side} game={game} />)}
        {ROLES.map((role) => [game.blue, game.red].map((team, i) => {
          const id = team.roles[role]
          return (
            <div key={role + i} title={id ? `${ROLE_LABEL[role]}: ${name(id)}` : ROLE_LABEL[role]} className={clsx('mt-1 flex h-7 min-w-0 items-center gap-1.5', i && 'flex-row-reverse text-right')}>
              {id ? <ChampionPortrait id={id} size={28} /> : <span aria-hidden className="size-7 shrink-0 rounded-sm border border-dashed border-line" />}
              <span className={clsx('truncate font-display text-[13px]', !id && 'text-ink-3')}>{id ? name(id) : ROLE_LABEL[role]}</span>
            </div>
          )
        }))}
      </div>
      <div className="flex-1 border-t border-line px-3 py-2.5">
        <h4 className="num mb-1.5 text-xs text-ink-2">{total ? `${total} locked at the start` : 'Nothing locked at the start'}</h4>
        <div className="flex flex-col gap-1.5">
          {locks.map((g) => (
            <div key={g.game} className="flex gap-1.5">
              <span className="num w-5 shrink-0 text-xs text-ink-3">G{g.game}</span>
              <ul className="flex flex-wrap gap-1">{g.locks.map((l) => <li key={l.champion_id} title={l.message}><ChampionPortrait id={l.champion_id} size={24} /></li>)}</ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function TeamHead({ side, game }: { side: Side; game: GameState }) {
  const { name } = useChampions()
  const team = teamOn(game, side)
  const red = side === 'RED'
  return (
    <div className={clsx('min-w-0 border-t-2 pt-1', red ? 'border-red-team text-right' : 'border-blue-team')}>
      <div className="truncate text-xs font-medium" title={team.name}>{team.name}</div>
      <ul aria-label="Bans" className={clsx('my-1 flex gap-0.5', red && 'flex-row-reverse')}>
        {slotsOf(game, side, 'BAN').map((b) => (
          <li key={b.step.index} title={b.championId ? `Banned ${name(b.championId)}` : b.skipped ? 'Skipped ban' : 'No ban yet'} className="relative flex size-[18px] overflow-hidden rounded-xs bg-raised">
            {b.championId && <><ChampionPortrait id={b.championId} size={18} dimmed /><Slash /></>}
          </li>
        ))}
      </ul>
    </div>
  )
}
