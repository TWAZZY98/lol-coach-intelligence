import { Navigate, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError, api } from '@/api/client'
import type { SeriesState } from '@/api/types'
import { Button, Empty, ErrorState, Field, Loading, Page, Panel, SampleTag, Select } from '@/components/ui'
import { DraftBoard } from './DraftBoard'
import { Segmented } from './bits'
import { storeSeries, useSeries, useSeriesList, useTeams } from './hooks'
import { formatDate, gameToOpen, RULE_INFO, type RulePreset } from './logic'

export function DraftPage() {
  const { seriesId, game } = useParams()
  return seriesId ? <OpenSeries id={seriesId} number={game ? Number(game) : undefined} /> : <DraftStart />
}

function OpenSeries({ id, number }: { id: string; number?: number }) {
  const navigate = useNavigate()
  const { data: series, error, isPending, refetch } = useSeries(id)
  if (isPending) return <Loading label="Opening the draft" />
  if (!series) {
    return error instanceof ApiError && error.status === 404
      ? <Page title="DraftMaster"><Empty action={<Button onClick={() => void navigate('/draft')}>Choose a series</Button>}>This series no longer exists.</Empty></Page>
      : <ErrorState error={error} retry={() => void refetch()} />
  }
  const game = series.games.find((g) => g.number === (number ?? gameToOpen(series)))
  if (!game) return <Navigate to={`/draft/${id}/${series.current_game}`} replace />
  return <DraftBoard key={`${id}-${game.number}`} series={series} game={game} />
}

function DraftStart() {
  const navigate = useNavigate()
  const client = useQueryClient()
  const recent = useSeriesList()
  const teams = useTeams()
  const [opponent, setOpponent] = useState('')
  const [bestOf, setBestOf] = useState(3)
  const [preset, setPreset] = useState<RulePreset>('FULL_FEARLESS')
  const [state, setState] = useState<{ pending: boolean; error?: string }>({ pending: false })
  const team = teams.data?.find((t) => t.id === opponent)

  async function start() {
    if (state.pending) return
    setState({ pending: true })
    try {
      const series = await api.post<SeriesState>('/series', {
        name: team ? `Prep vs ${team.name}` : 'Practice draft', best_of: bestOf, opponent_team_id: team?.id ?? null, rules: { preset },
      })
      storeSeries(client, series)
      void navigate(`/draft/${series.id}/1`)
    } catch (e) {
      setState({ pending: false, error: e instanceof Error ? e.message : 'The series could not be started.' })
    }
  }

  return (
    <Page title="DraftMaster" lead="Start a draft, or carry on where you left off.">
      <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
        <Panel title="New draft" className="self-start">
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void start() }}>
            <Field label="Opponent">
              <Select value={opponent} onChange={(e) => setOpponent(e.target.value)}>
                <option value="">Not scouted</option>
                {teams.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
            {team?.is_sample && <div><SampleTag /></div>}
            <div className="flex flex-col gap-1"><span className="text-[13px] font-medium text-ink-2">Length</span>
              <Segmented label="Length" value={bestOf} onChange={setBestOf} options={[1, 3, 5].map((n) => ({ value: n, label: `Best of ${n}` }))} /></div>
            <Field label="Rules" hint={RULE_INFO[preset].text}>
              <Select value={preset} onChange={(e) => setPreset(e.target.value as RulePreset)}>
                {(['FULL_FEARLESS', 'SOFT_FEARLESS', 'STANDARD'] as const).map((p) => <option key={p} value={p}>{RULE_INFO[p].label}</option>)}
              </Select>
            </Field>
            {state.error && <p role="alert" className="text-[13px] text-warn">{state.error}</p>}
            <div className="flex gap-2">
              <Button type="submit" variant="primary" disabled={state.pending}>{state.pending ? 'Starting' : 'Start drafting'}</Button>
              <Button variant="ghost" onClick={() => void navigate('/series?new=1')}>More options</Button>
            </div>
          </form>
        </Panel>
        <Panel title="Recent series" flush>
          {recent.isPending ? <Loading /> : recent.error ? <ErrorState error={recent.error} retry={() => void recent.refetch()} />
            : !recent.data.length ? <Empty>No series yet. Your drafts will be listed here.</Empty> : (
              <ul className="divide-y divide-line">
                {recent.data.slice(0, 8).map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => void navigate(`/draft/${s.id}`)} className="flex w-full items-center gap-4 px-3.5 py-2.5 text-left hover:bg-raised focus-visible:-outline-offset-2">
                      <span className="min-w-0 flex-1"><b className="block truncate font-semibold">{s.name}</b>
                        <span className="block truncate text-xs text-ink-2">vs {s.opponent_name}, {RULE_INFO[s.rules.preset].label}, best of {s.best_of}</span></span>
                      <span className="num font-display text-lg font-semibold">{s.score.US} : {s.score.THEM}</span>
                      <span className="w-28 text-right text-xs text-ink-2">{s.finished ? 'Finished' : `Game ${s.current_game} next`}<span className="block text-ink-3">{formatDate(s.updated_at)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </Panel>
      </div>
    </Page>
  )
}
