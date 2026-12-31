import clsx from 'clsx'
import { Check, GitBranch, Lock, Pencil } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api } from '@/api/client'
import type { GameState, SeriesState } from '@/api/types'
import { Button, SampleTag, Select } from '@/components/ui'
import { Tip } from './bits'
import { useTeams, type useSeriesAction } from './hooks'
import { describeRules, gameStatus, RULE_INFO, sideOf, type GameStatus } from './logic'

const STATUS: Record<GameStatus, string> = { won: 'Won', lost: 'Lost', drafted: 'Drafted', live: 'Live', ready: 'Next', locked: 'Locked' }

export function TopBar({ series, game, action }: { series: SeriesState; game: GameState; action: ReturnType<typeof useSeriesAction> }) {
  const navigate = useNavigate()
  const teams = useTeams()
  const linked = teams.data?.find((t) => t.id === series.opponent_team_id)

  async function branch() {
    const copy = await action.run('branch', () => api.post<SeriesState>(`/series/${series.id}/clone`,
      { name: `${series.name.slice(0, 100)}, other line`, keep_games: game.number - 1 }))
    if (copy) void navigate(`/draft/${copy.id}/${game.number}`)
  }

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-3">
      <SeriesName series={series} save={(name) => action.run('rename', () => api.patch(`/series/${series.id}`, { name }))} />
      <div className="num flex min-w-0 shrink items-center gap-1.5 text-[13px]" aria-label={`Series score: ${series.our_name} ${series.score.US}, ${series.opponent_name} ${series.score.THEM}`}>
        <Dot side={sideOf(game, 'US')} /><span className="max-w-28 truncate text-ink-2">{series.our_name}</span>
        <b className="font-display text-lg leading-none font-semibold">{series.score.US}</b>
        <span className="text-ink-3">:</span>
        <b className="font-display text-lg leading-none font-semibold">{series.score.THEM}</b>
        <span className="max-w-28 truncate text-ink-2">{series.opponent_name}</span><Dot side={sideOf(game, 'THEM')} />
      </div>
      <Tip side="bottom" text={describeRules(series.rules)}>
        <button type="button" className="hidden shrink-0 cursor-help rounded-sm bg-raised px-1.5 py-px text-xs font-medium text-ink-2 min-[1360px]:block">
          {RULE_INFO[series.rules.preset].label}, best of {series.best_of}
        </button>
      </Tip>

      <nav aria-label="Games" className="mx-auto flex h-full shrink-0 items-stretch">
        {series.games.map((g) => {
          const status = gameStatus(g)
          return (
            <Tip key={g.number} side="bottom" text={status === 'locked' ? g.locked_reason : null}>
              <Link to={`/draft/${series.id}/${g.number}`} aria-current={g.number === game.number ? 'page' : undefined}
                aria-label={`Game ${g.number}, ${STATUS[status].toLowerCase()}${status === 'locked' ? `. ${g.locked_reason}` : ''}`}
                className={clsx('flex items-center gap-1.5 border-b-2 px-2.5 text-[13px] font-medium transition-colors',
                  g.number === game.number ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
                G{g.number}
                {status === 'locked' ? <Lock className="size-3" aria-hidden />
                  : <span className={clsx('flex items-center gap-0.5 text-xs font-normal', status === 'won' ? 'text-good' : 'text-ink-3')}>
                    {status === 'won' && <Check className="size-3" aria-hidden />}{STATUS[status]}
                  </span>}
              </Link>
            </Tip>
          )
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-2">
        <Select aria-label="Scouted opponent" className="w-36 min-[1700px]:w-48" value={series.opponent_team_id ?? ''} disabled={!!action.pending}
          title={teams.isError ? 'The team list could not be loaded' : 'Scouted opponent'}
          onChange={(e) => void action.run('opponent', () => api.patch(`/series/${series.id}`, { opponent_team_id: e.target.value || null }))}>
          <option value="">Not scouted</option>
          {teams.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        {linked?.is_sample && <SampleTag />}
        <Tip side="bottom" text={`Copy the series up to game ${game.number} and draft it differently. This one stays as it is.`}>
          <Button onClick={() => void branch()} disabled={!!action.pending} aria-label="Try another line">
            <GitBranch className="size-3.5" aria-hidden /><span className="hidden min-[1500px]:inline">Try another line</span>
          </Button>
        </Tip>
      </div>
    </header>
  )
}

const Dot = ({ side }: { side: 'BLUE' | 'RED' }) =>
  <i aria-hidden className={clsx('h-3.5 w-1 shrink-0', side === 'BLUE' ? 'bg-blue-team' : 'bg-red-team')} />

function SeriesName({ series, save }: { series: SeriesState; save: (name: string) => Promise<unknown> }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <h1 className="min-w-24 shrink">
        <button type="button" onClick={() => setDraft(series.name)} title="Rename series"
          className="group flex max-w-52 items-center gap-1.5 font-display text-[17px] leading-none font-semibold min-[1700px]:max-w-80">
          <span className="truncate py-1">{series.name}</span><Pencil className="size-3 shrink-0 text-ink-3 group-hover:text-ink" aria-hidden />
        </button>
      </h1>
    )
  }
  const done = () => {
    if (draft.trim() && draft.trim() !== series.name) void save(draft.trim())
    setDraft(null)
  }
  return (
    <input autoFocus aria-label="Series name" value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} onBlur={done}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setDraft(null) }}
      className="h-8 w-52 rounded-md border border-line-strong bg-page px-2 text-[13px]" />
  )
}
