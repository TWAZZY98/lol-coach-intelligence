import clsx from 'clsx'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import type { TeamSummary } from '@/api/types'
import { Empty, ErrorState, Input, Loading, Page, Panel, SampleTag } from '@/components/ui'
import { formatMatchDate, formatRate, formatRecord, plural, styleLabel } from '../scouting/format'
import { LinkButton, SaveStar, TD, TextLink, TH } from '../scouting/parts'
import { useDebounced, useTeams } from '../scouting/queries'
import { StyleMap } from './StyleMap'

const COLUMNS = [
  ['name', 'Team'], ['games', 'Games'], ['record', 'Record'], ['style', 'Style'], ['last', 'Last match'],
] as const
type Column = (typeof COLUMNS)[number][0]

const VALUE: Record<Column, (t: TeamSummary) => string | number | null> = {
  name: (t) => t.name.toLowerCase(), games: (t) => t.games, record: (t) => (t.games ? t.wins / t.games : null),
  style: (t) => styleLabel(t.archetype), last: (t) => t.last_match,
}

/** Rows without a value stay at the end in both directions. */
export function sortTeams(teams: TeamSummary[], column: Column, descending: boolean) {
  return [...teams].sort((a, b) => {
    const [x, y] = [VALUE[column](a), VALUE[column](b)]
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1
    return (x < y ? -1 : x > y ? 1 : 0) * (descending ? -1 : 1)
  })
}

const PAGE = 50

export function TeamsPage() {
  const [text, setText] = useState('')
  const [savedOnly, setSavedOnly] = useState(false)
  const [sort, setSort] = useState<{ column: Column; descending: boolean } | null>(null)
  const [shown, setShown] = useState(PAGE)
  const search = useDebounced(text.trim())
  const all = useTeams()
  const found = useTeams(search)
  const [mapChoice, setMapChoice] = useState<'imported' | 'sample' | null>(null)
  const hasImported = !!all.data?.some((t) => !t.is_sample)
  const hasSample = !!all.data?.some((t) => t.is_sample)
  const map = mapChoice ?? (hasImported || !hasSample ? 'imported' : 'sample')

  const visible = (found.data ?? []).filter((t) => !savedOnly || t.saved)
  const rows = sort ? sortTeams(visible, sort.column, sort.descending) : visible

  return (
    <Page title="Team Intelligence" lead="Every team in your match data, and how their playing styles compare."
      actions={<LinkButton to="/scouting?view=data">Import matches</LinkButton>}>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <Panel className="lg:col-span-7" flush title={found.data ? plural(rows.length, 'team') : 'Teams'} actions={
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-[13px] text-ink-2"><input type="checkbox" className="accent-accent" checked={savedOnly} onChange={(e) => setSavedOnly(e.target.checked)} />Saved only</label>
            <Input type="search" aria-label="Search teams" placeholder="Search teams" className="h-7 w-44" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        }>
          {found.isPending ? <Loading /> : found.isError ? <ErrorState error={found.error} retry={() => void found.refetch()} /> : !rows.length ? (
            search || savedOnly ? <Empty>{search ? `No team matches "${search}"${savedOnly ? ' among saved teams' : ''}.` : 'No saved teams. Mark a team with the star to keep it here.'}</Empty>
              : <Empty action={<LinkButton to="/scouting?view=data">Import matches</LinkButton>}>No teams yet. They appear once you import matches.</Empty>
          ) : (
            <>
              <table className="w-full text-[13px]">
                <caption className="sr-only">Teams</caption>
                <thead><tr className="border-b border-line">
                  <th scope="col" className="w-10"><span className="sr-only">Saved</span></th>
                  {COLUMNS.map(([key, label]) => {
                    const on = sort?.column === key
                    const Arrow = on && sort.descending ? ArrowDown : ArrowUp
                    return (
                      <th key={key} scope="col" aria-sort={on ? (sort.descending ? 'descending' : 'ascending') : 'none'} className={clsx(TH, 'px-2!', key === 'games' && 'text-right')}>
                        <button type="button" className={clsx('inline-flex items-center gap-1 hover:text-ink', on && 'text-ink')}
                          onClick={() => setSort({ column: key, descending: on ? !sort.descending : key === 'games' || key === 'record' || key === 'last' })}>
                          {label}<Arrow className={clsx('size-3', !on && 'opacity-0')} aria-hidden />
                        </button>
                      </th>
                    )
                  })}
                </tr></thead>
                <tbody>
                  {rows.slice(0, shown).map((team) => (
                    <tr key={team.id} className="border-b border-line/60 last:border-0 hover:bg-raised/50">
                      <td className="py-1 pl-2"><SaveStar team={team} /></td>
                      <th scope="row" className="px-2 py-1.5 text-left font-normal">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><TextLink to={`/teams/${encodeURIComponent(team.id)}`}>{team.name}</TextLink>{team.is_sample && <SampleTag />}</span>
                      </th>
                      <td className={`${TD} num pr-6 text-right`}>{team.games}</td>
                      <td className={`${TD} num px-2! whitespace-nowrap`}>{formatRecord(team)} <span className="text-ink-3">{team.games ? formatRate(team.wins / team.games) : ''}</span></td>
                      <td className={`${TD} px-2!`}>{styleLabel(team.archetype) ?? <span className="text-ink-3">Not classified</span>}</td>
                      <td className={`${TD} num px-2! whitespace-nowrap text-ink-2`}>{formatMatchDate(team.last_match)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > shown && <button type="button" className="w-full border-t border-line py-2 text-[13px] text-ink-2 hover:text-ink" onClick={() => setShown(shown + PAGE)}>Show more ({rows.length - shown} left)</button>}
            </>
          )}
        </Panel>
        <Panel className="lg:col-span-5" title="Playing-style map" actions={hasImported && hasSample ? (
          <div role="group" aria-label="Teams on the map" className="flex gap-1">
            {(['imported', 'sample'] as const).map((key) => (
              <button key={key} type="button" aria-pressed={map === key} onClick={() => setMapChoice(key)}
                className={clsx('h-7 rounded-md px-2.5 text-[13px] font-medium', map === key ? 'bg-raised text-ink' : 'text-ink-2 hover:text-ink')}>{key === 'imported' ? 'Imported teams' : 'Sample teams'}</button>
            ))}
          </div>
        ) : undefined}>
          {all.isPending ? <Loading /> : <StyleMap key={map} sample={map === 'sample'} teams={all.data ?? []} />}
        </Panel>
      </div>
    </Page>
  )
}
