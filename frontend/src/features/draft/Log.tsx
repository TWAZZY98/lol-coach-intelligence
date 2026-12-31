import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'
import { useChampions } from '@/api/champions'
import { api } from '@/api/client'
import type { GameState, SeriesState } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button } from '@/components/ui'
import { storeSeries } from './hooks'
import { teamOn } from './logic'

export function Log({ series, game }: { series: SeriesState; game: GameState }) {
  const { name } = useChampions()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Notes series={series} game={game} />
      <h3 className="px-3 pt-3 pb-1.5 text-[13px] font-semibold">Draft actions</h3>
      <ol reversed className="min-h-0 flex-1 overflow-y-auto pb-2">
        {game.actions.length === 0 && <li className="px-3 text-ink-3">No action yet.</li>}
        {game.actions.toReversed().map((a) => (
          <li key={a.step} className="flex h-8 items-center gap-2 px-3 text-[13px]">
            <span className="num w-5 text-right text-xs text-ink-3">{a.step + 1}</span>
            <i aria-hidden className={clsx('h-5 w-1', a.side === 'BLUE' ? 'bg-blue-team' : 'bg-red-team')} />
            {a.champion_id ? <ChampionPortrait id={a.champion_id} size={24} dimmed={a.type === 'BAN'} /> : <span className="size-6 rounded-sm bg-raised" />}
            <span className="truncate"><span className="text-ink-2">{teamOn(game, a.side).name} {a.champion_id ? (a.type === 'BAN' ? 'banned' : 'picked') : 'skipped a ban'}</span> {a.champion_id && name(a.champion_id)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Notes({ series, game }: { series: SeriesState; game: GameState }) {
  const client = useQueryClient()
  const [text, setText] = useState(game.notes)
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle')
  const dirty = text !== game.notes
  async function save() {
    if (!dirty || state === 'saving') return
    setState('saving')
    try {
      storeSeries(client, await api.patch<SeriesState>(`/series/${series.id}/games/${game.number}`, { notes: text }))
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="shrink-0 border-b border-line p-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">Game {game.number} notes</span>
        <textarea value={text} maxLength={5000} rows={5} onChange={(e) => setText(e.target.value)} onBlur={() => void save()}
          placeholder="Plan, win condition, what to ban next game"
          className="resize-none rounded-md border border-line bg-page p-2 text-[13px] placeholder:text-ink-3" />
      </label>
      <div className="mt-1.5 flex h-7 items-center justify-between text-xs text-ink-3">
        <span role="status">{state === 'saving' ? 'Saving' : state === 'failed' ? <span className="text-warn">Not saved. Try again.</span> : dirty ? 'Not saved yet' : text ? 'Saved' : ''}</span>
        {dirty && <Button className="h-7!" disabled={state === 'saving'} onClick={() => void save()}>Save notes</Button>}
      </div>
    </div>
  )
}
