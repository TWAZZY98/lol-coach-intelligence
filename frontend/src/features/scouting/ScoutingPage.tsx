import clsx from 'clsx'
import { FileText, Swords } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { Button, Empty, ErrorState, Loading, Page, SampleTag } from '@/components/ui'
import { formatMatchDate, plural } from './format'
import { ImportArea } from './ImportArea'
import { MacroProfile } from './MacroProfile'
import { FailureNote, LinkButton, Notices, SaveStar, TextLink } from './parts'
import { SAMPLE_OPPONENT, useCreateReport, useProfile } from './queries'
import { TeamPicker } from './TeamPicker'

export function ScoutingPage() {
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'data' ? 'data' : 'profile'
  const teamId = params.get('team')
  const versusId = params.get('versus')

  const link = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) if (value) next.set(key, value); else next.delete(key)
    return next
  }
  const tab = (key: 'profile' | 'data', label: string) => (
    <Link to={{ search: link({ view: key === 'data' ? 'data' : null }).toString() }} aria-current={view === key ? 'page' : undefined}
      className={clsx('-mb-px border-b-2 px-1 pb-2 text-[13px] font-medium', view === key ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>
      {label}
    </Link>
  )

  return (
    <Page title="MacroScout" lead="How an opponent plays the map, measured from the matches you imported.">
      <nav aria-label="MacroScout views" className="mb-4 flex gap-5 border-b border-line">{tab('profile', 'Opponent')}{tab('data', 'Match data')}</nav>
      {view === 'data' ? <ImportArea /> : (
        <OpponentView teamId={teamId} versusId={versusId}
          onTeam={(id) => setParams(link({ team: id, versus: id === versusId ? null : versusId }))} onVersus={(id) => setParams(link({ versus: id }))} />
      )}
    </Page>
  )
}

function OpponentView({ teamId, versusId, onTeam, onVersus }:
  { teamId: string | null; versusId: string | null; onTeam: (id: string | null) => void; onVersus: (id: string | null) => void }) {
  const profile = useProfile(teamId)
  const versus = useProfile(versusId)
  const report = useCreateReport()
  const team = profile.data?.team

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <TeamPicker label="Opponent" className="w-72" value={team ?? null} exclude={versusId} onChange={(t) => t && onTeam(t.id)} />
        {teamId && <TeamPicker label="Compare with" className="w-72" value={versus.data?.team ?? null} exclude={teamId} placeholder="No second team" clearable onChange={(t) => onVersus(t?.id ?? null)} />}
        {team && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button disabled={report.isPending || team.games === 0} onClick={() => report.mutate(team.id)}>
              <FileText className="size-4" aria-hidden />{report.isPending ? 'Creating report' : 'Create scouting report'}
            </Button>
            <LinkButton to={`/series?opponent=${encodeURIComponent(team.id)}`} variant="primary"><Swords className="size-4" aria-hidden />Draft against this team</LinkButton>
          </div>
        )}
      </div>
      <FailureNote error={report.error ?? (versusId ? versus.error : null)} />

      {!teamId ? (
        <Empty action={<LinkButton to={`/scouting?team=${SAMPLE_OPPONENT}`}>Open the sample opponent</LinkButton>}>
          Choose an opponent to see their style, first objectives and early game. Add your own matches under Match data.
        </Empty>
      ) : profile.isPending ? <Loading label="Reading matches" /> : profile.isError ? (
        <ErrorState error={profile.error} retry={() => void profile.refetch()} />
      ) : (
        <>
          <div className="mb-4 space-y-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-xl leading-tight font-semibold">{profile.data.team.name}</h2>
              {profile.data.team.is_sample && <SampleTag />}
              <SaveStar team={profile.data.team} />
              <p className="num text-ink-2">
                {plural(profile.data.team.wins, 'win')} in {plural(profile.data.team.games, 'game')}, last match {formatMatchDate(profile.data.team.last_match)}
                {profile.data.team.leagues.length > 0 && `, ${profile.data.team.leagues.join(', ')}`}
              </p>
              <TextLink to={`/teams/${encodeURIComponent(profile.data.team.id)}`} className="ml-auto text-[13px]">Champion pool and bans</TextLink>
            </div>
            <Notices items={profile.data.warnings} />
          </div>
          <MacroProfile profile={profile.data} other={versusId ? versus.data : undefined} />
        </>
      )}
    </>
  )
}
