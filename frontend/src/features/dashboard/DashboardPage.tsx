import { ArrowRight } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api } from '@/api/client'
import type { SeriesState, SeriesSummary, TeamSummary } from '@/api/types'
import { Button, Empty, ErrorState, Field, Loading, Page, Panel, SampleTag, Select } from '@/components/ui'
import { formatMatchDate, formatRecord, formatSchedule, formatTimestamp, plural, styleLabel } from '../scouting/format'
import { Champion, FailureNote, IntervalBar, LinkButton, StatValue, TextLink } from '../scouting/parts'
import { loadSample, SAMPLE_OPPONENT, useImport, useProfile, useReports, useSeriesList, useTeams } from '../scouting/queries'
import { TeamPicker } from '../scouting/TeamPicker'
import { clearFirsts, focusTeam, splitSeries } from './insights'

const draftLink = (s: SeriesSummary) => `/draft/${s.id}/${s.current_game}`
const opponentLink = (id: string) => `/scouting?team=${encodeURIComponent(id)}`

function progress(s: SeriesSummary) {
  const score = `${s.score.US ?? 0}-${s.score.THEM ?? 0}`
  if (s.finished) return `Finished ${score}`
  if (!s.games_started) return `Best of ${s.best_of}, not started`
  return `Game ${s.current_game} of ${s.best_of}, score ${score}`
}

const Row = ({ children }: { children: ReactNode }) =>
  <li className="flex items-center justify-between gap-4 border-b border-line/60 px-3.5 py-2.5 last:border-0">{children}</li>

function StartDraft() {
  const navigate = useNavigate()
  const client = useQueryClient()
  const [team, setTeam] = useState<TeamSummary | null>(null)
  const [bestOf, setBestOf] = useState('5')
  const [preset, setPreset] = useState<'FULL_FEARLESS' | 'SOFT_FEARLESS' | 'STANDARD'>('FULL_FEARLESS')
  const start = useMutation({
    mutationFn: () => api.post<SeriesState>('/series', {
      name: team ? `Simulation against ${team.name}` : 'Draft simulation', best_of: Number(bestOf), rules: { preset },
      ...(team && { opponent_team_id: team.id, opponent_name: team.name.slice(0, 60) }),
    }),
    onSuccess: (series) => { void client.invalidateQueries({ queryKey: ['series'] }); void navigate(`/draft/${series.id}/1`) },
  })
  return (
    <Panel title="Start a draft simulation">
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); start.mutate() }}>
        <TeamPicker label="Opponent (optional)" value={team} onChange={setTeam} clearable placeholder="No opponent data" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Length"><Select value={bestOf} onChange={(e) => setBestOf(e.target.value)}><option value="1">Best of 1</option><option value="3">Best of 3</option><option value="5">Best of 5</option></Select></Field>
          <Field label="Rules"><Select value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)}><option value="FULL_FEARLESS">Full Fearless</option><option value="SOFT_FEARLESS">Soft Fearless</option><option value="STANDARD">Standard</option></Select></Field>
        </div>
        <FailureNote error={start.error} />
        <div className="flex items-center justify-between gap-3">
          <TextLink to="/series" className="text-[13px]">Plan with a date and sides</TextLink>
          <Button type="submit" variant="primary" disabled={start.isPending}>{start.isPending ? 'Starting' : 'Start draft'}</Button>
        </div>
      </form>
    </Panel>
  )
}

function OpponentBrief({ id, why }: { id: string; why: string }) {
  const profile = useProfile(id)
  if (profile.isPending) return <Panel title={why}><Loading /></Panel>
  if (profile.isError) return <Panel title={why}><ErrorState error={profile.error} retry={() => void profile.refetch()} /></Panel>
  const { team, archetype, stats, champions } = profile.data
  const firsts = clearFirsts(profile.data)
  const gold = stats.find((s) => s.key === 'gold_diff_15')
  const top = champions.filter((c) => c.picks > 1).slice(0, 3)
  const line = 'grid grid-cols-[150px_1fr] items-center gap-4 border-b border-line/60 px-3.5 py-3 last:border-0'
  return (
    <Panel flush title={<span className="flex items-center gap-2">{why}: {team.name}{team.is_sample && <SampleTag />}</span>}
      actions={<TextLink to={opponentLink(team.id)} className="text-[13px] whitespace-nowrap">Full profile</TextLink>}>
      <dl className="text-[13px]">
        <div className={line}>
          <dt className="text-ink-2">Playing style</dt>
          <dd><span className="text-sm font-medium">{archetype?.label ?? 'Not classified'}</span> <span className="num text-ink-3">{archetype ? `${archetype.confidence} confidence, ` : ''}n={team.games}</span></dd>
        </div>
        <div className={line}>
          <dt className="text-ink-2">First objectives</dt>
          <dd>{firsts.length ? <ul>{firsts.slice(0, 2).map((s) => (
            <li key={s.key} className="grid grid-cols-[110px_1fr_42px_40px] items-center gap-2"><span>{s.label}</span><IntervalBar lanes={[{ stat: s }]} /><span className="text-right"><StatValue stat={s} /></span><span className="num text-right text-xs text-ink-3">n={s.n}</span></li>
          ))}</ul> : <span className="text-ink-2">None is clearly above or below 50% in {plural(team.games, 'game')}.</span>}</dd>
        </div>
        {gold && <div className={line}><dt className="text-ink-2">Gold difference at 15</dt><dd><StatValue stat={gold} className="text-sm" /> <span className="num text-ink-3">average, n={gold.n}</span></dd></div>}
        <div className={line}>
          <dt className="text-ink-2">Most picked</dt>
          <dd>{top.length ? <ul className="flex flex-wrap gap-x-6 gap-y-2">{top.map((c) => <li key={c.champion_id}><Champion id={c.champion_id} size={32} strong note={<span className="num">{c.picks} of {team.games} games, {c.wins} won</span>} /></li>)}</ul> : <span className="text-ink-2">No champion was picked more than once.</span>}</dd>
        </div>
      </dl>
    </Panel>
  )
}

export function FirstUse({ hasSample }: { hasSample: boolean }) {
  const load = useImport<void>(loadSample)
  const steps = [
    ['Read the opponent', 'See how the Cinder Jackals play the map, with sample sizes.', opponentLink(SAMPLE_OPPONENT), 'Open profile'],
    ['Draft against them', 'Set up a Fearless series. Suggestions use their picks and bans.', `/series?opponent=${SAMPLE_OPPONENT}`, 'Set up series'],
    ['Bring your own matches', "Import JSON, CSV or an Oracle's Elixir file.", '/scouting?view=data', 'Import matches'],
  ] as const
  return (
    <Panel title={<span className="flex items-center gap-2">Try it with a sample opponent <SampleTag /></span>} flush>
      {hasSample ? (
        <ol>{steps.map(([title, text, to, action], i) => (
          <li key={title} className="flex items-center gap-4 border-b border-line/60 px-3.5 py-3.5 last:border-0">
            <span className="num w-4 text-ink-3">{i + 1}</span>
            <div className="min-w-0 flex-1"><p className="font-medium">{title}</p><p className="text-[13px] text-ink-2">{text}</p></div>
            <LinkButton to={to} variant={i === 0 ? 'primary' : 'secondary'}>{action}<ArrowRight className="size-3.5" aria-hidden /></LinkButton>
          </li>
        ))}</ol>
      ) : (
        <Empty action={<div className="flex flex-wrap justify-center gap-2"><Button variant="primary" disabled={load.isPending} onClick={() => load.mutate()}>{load.isPending ? 'Loading' : 'Load sample data'}</Button><LinkButton to="/scouting?view=data">Import matches</LinkButton><FailureNote error={load.error} /></div>}>
          Load six invented teams to try scouting and drafting, or import your own matches.
        </Empty>
      )}
    </Panel>
  )
}

export function DashboardPage() {
  const series = useSeriesList()
  const teams = useTeams()
  const reports = useReports()
  const [now] = useState(() => new Date())

  if (series.isPending || teams.isPending || reports.isPending) return <Page title="Dashboard"><Loading /></Page>
  const failed = [series, teams, reports].find((q) => q.isError)
  if (!series.data || !teams.data || !reports.data) return <Page title="Dashboard"><ErrorState error={failed?.error} retry={() => { void series.refetch(); void teams.refetch(); void reports.refetch() }} /></Page>

  const { upcoming, recent } = splitSeries(series.data, now)
  const saved = teams.data.filter((t) => t.saved)
  const focus = focusTeam(upcoming, recent, teams.data)
  const firstUse = !series.data.length && !reports.data.length && !saved.length

  if (firstUse) {
    const hasSample = teams.data.some((t) => t.id === SAMPLE_OPPONENT)
    return (
      <Page title="Dashboard" lead="Prepare your next series: study the opponent, then rehearse the draft.">
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8"><FirstUse hasSample={hasSample} />{hasSample && <OpponentBrief id={SAMPLE_OPPONENT} why="Sample opponent" />}</div>
          <div className="lg:col-span-4"><StartDraft /></div>
        </div>
      </Page>
    )
  }
  return (
    <Page title="Dashboard" lead="Prepare your next series: study the opponent, then rehearse the draft.">
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          {focus && <OpponentBrief key={focus.id} {...focus} />}
          <Panel title="Continue a draft" flush actions={<TextLink to="/series" className="text-[13px]">All series</TextLink>}>
            {recent.length ? <ul>{recent.slice(0, 5).map((s) => (
              <Row key={s.id}>
                <div className="min-w-0"><p className="truncate font-medium">{s.name}</p><p className="truncate text-[13px] text-ink-2">{s.our_name} against {s.opponent_name}</p></div>
                <div className="flex shrink-0 items-center gap-4"><p className="num text-right text-[13px] text-ink-2">{progress(s)}<span className="block text-xs text-ink-3">Changed {formatTimestamp(s.updated_at)}</span></p><LinkButton to={draftLink(s)}>{s.finished ? 'Review' : s.games_started ? 'Continue' : 'Start'}</LinkButton></div>
              </Row>
            ))}</ul> : <Empty>No drafts yet. Start one on the right.</Empty>}
          </Panel>
          <Panel title="Recent reports" flush actions={<TextLink to="/reports" className="text-[13px]">All reports</TextLink>}>
            {reports.data.length ? <ul>{reports.data.slice(0, 4).map((r) => (
              <Row key={r.id}>
                <div className="min-w-0"><p className="flex items-center gap-2"><TextLink to={`/reports/${r.id}`}>{r.team_name}</TextLink>{r.is_sample && <SampleTag />}</p><p className="truncate text-[13px] text-ink-2">{r.headline.replace(`${r.team_name}: `, '')}</p></div>
                <p className="num shrink-0 text-xs text-ink-3">{formatTimestamp(r.created_at)}</p>
              </Row>
            ))}</ul> : <Empty>No reports yet. Create one from an opponent's profile.</Empty>}
          </Panel>
        </div>
        <div className="space-y-4 lg:col-span-4">
          <Panel title="Upcoming series" flush>
            {upcoming.length ? <ul>{upcoming.slice(0, 5).map((s) => (
              <Row key={s.id}>
                <div className="min-w-0"><p className="num text-[13px] text-ink-2">{formatSchedule(s.scheduled_for!)}</p><p className="truncate font-medium">{s.opponent_name}</p><p className="text-[13px] text-ink-2">{progress(s)}</p></div>
                <LinkButton to={draftLink(s)}>Prepare</LinkButton>
              </Row>
            ))}</ul> : <Empty action={<LinkButton to="/series">Plan a series</LinkButton>}>Nothing scheduled.</Empty>}
          </Panel>
          <StartDraft />
          <Panel title="Saved opponents" flush>
            {saved.length ? <ul>{saved.slice(0, 6).map((t) => (
              <Row key={t.id}>
                <div className="min-w-0"><p className="flex flex-wrap items-center gap-x-2"><TextLink to={opponentLink(t.id)}>{t.name}</TextLink>{t.is_sample && <SampleTag />}</p><p className="text-[13px] text-ink-2">{styleLabel(t.archetype) ?? 'Not classified'}</p></div>
                <p className="num shrink-0 text-right text-[13px] text-ink-2">{formatRecord(t)} in {plural(t.games, 'game')}<span className="block text-xs text-ink-3">Last {formatMatchDate(t.last_match)}</span></p>
              </Row>
            ))}</ul> : <Empty action={<LinkButton to="/teams">Browse teams</LinkButton>}>Mark a team with the star to keep it here.</Empty>}
          </Panel>
        </div>
      </div>
    </Page>
  )
}
