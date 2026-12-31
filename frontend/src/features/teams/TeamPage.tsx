import clsx from 'clsx'
import { FileText, Swords } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, ROLES, type Role, type TeamProfile } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button, Empty, ErrorState, Loading, Page, Panel, SampleTag, Tag } from '@/components/ui'
import { formatDuration, formatGold, formatInterval, formatMatchDate, formatRate, plural, styleLabel } from '../scouting/format'
import { Champion, FailureNote, LinkButton, Notices, SaveStar, TD, TextLink, TH } from '../scouting/parts'
import { useCreateReport, useProfile } from '../scouting/queries'
import { playersOf, poolFor } from './pool'

type Usage = TeamProfile['champions'][number]
const TOP = 6
const BANS = 8

function PoolRow({ usage, role, games }: { usage: Usage; role: Role | null; games: number }) {
  const picks = role ? usage.roles[role]! : usage.picks
  const flexed = role != null && picks !== usage.picks
  return (
    <li className="border-b border-line/60 px-3 py-2 last:border-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1"><Champion id={usage.champion_id} size={30} strong note={flexed ? `${usage.picks} picks over all roles` : undefined} /></span>
        <span className="num text-right text-[13px] leading-tight"><span className="font-medium">{picks}</span><span className="block text-xs text-ink-3">{formatRate(picks / games)}</span></span>
      </div>
      <span aria-hidden className="mt-1.5 block h-1 rounded-r-sm bg-page"><span className="block h-1 rounded-r-sm bg-ink-3" style={{ width: `${(100 * picks) / games}%` }} /></span>
      <p className="num mt-1 flex items-center justify-between gap-1 text-xs text-ink-2" title={formatInterval(usage.win_rate) ? `95% interval ${formatInterval(usage.win_rate)}` : undefined}>
        <span className={usage.small_sample ? 'text-ink-3' : ''}>{usage.wins} of {usage.picks} won, {formatRate(usage.win_rate.value)}</span>
        {usage.small_sample && <span className="text-ink-3" title="Fewer than five games. The win rate says little.">few games</span>}
      </p>
    </li>
  )
}

function RolePool({ title, usage, role, games }: { title: string; usage: Usage[]; role: Role | null; games: number }) {
  const [all, setAll] = useState(false)
  return (
    <section aria-label={`${title} champions`} className="min-w-0">
      <h3 className="flex items-baseline justify-between border-b border-line px-3 py-2 text-[13px] font-semibold">{title}<span className="num text-xs font-normal text-ink-3">{plural(usage.length, 'champion')}</span></h3>
      {usage.length ? <ul>{(all ? usage : usage.slice(0, TOP)).map((u) => <PoolRow key={u.champion_id} usage={u} role={role} games={games} />)}</ul>
        : <p className="px-3 py-3 text-[13px] text-ink-3">No picks recorded</p>}
      {usage.length > TOP && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="w-full border-t border-line/60 px-3 py-2 text-left text-xs text-ink-2 hover:text-ink">{all ? 'Show fewer' : `Show ${usage.length - TOP} more`}</button>}
    </section>
  )
}

function BanTable({ rows, caption, share }: { rows: { id: string; count: number; rate: number }[]; caption: string; share?: boolean }) {
  return (
    <table className="w-full text-[13px]">
      <caption className="sr-only">{caption}</caption>
      <thead><tr className="border-b border-line"><th scope="col" className={TH}>Champion</th><th scope="col" className={TH}><span className="sr-only">Share</span></th><th scope="col" className={`${TH} text-right`}>Bans</th>{share && <th scope="col" className={`${TH} text-right`}>Of games</th>}</tr></thead>
      <tbody>{rows.map((b) => (
        <tr key={b.id} className="border-b border-line/60 last:border-0">
          <th scope="row" className="px-3.5 py-1.5 text-left font-normal"><Champion id={b.id} /></th>
          <td className="w-1/4"><span aria-hidden className="block h-1.5 rounded-r-sm bg-ink-3" style={{ width: `${b.rate * 100}%` }} /></td>
          <td className="num px-3.5 text-right font-medium">{b.count}</td>
          {share && <td className="num px-3.5 text-right whitespace-nowrap text-ink-2">{formatRate(b.rate)}</td>}
        </tr>
      ))}</tbody>
    </table>
  )
}

function Recent({ matches }: { matches: TeamProfile['recent'] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <caption className="sr-only">Recent matches</caption>
        <thead><tr className="border-b border-line">
          {['Date', 'Opponent', 'Result', 'Picks, top to support', 'Bans'].map((h) => <th key={h} scope="col" className={TH}>{h}</th>)}
          <th scope="col" className={`${TH} text-right`}>Gold at 15</th><th scope="col" className={`${TH} text-right`}>Length</th>
        </tr></thead>
        <tbody>
          {matches.map((m) => (
            <tr key={m.id} className="border-b border-line/60 last:border-0">
              <td className={`${TD} num whitespace-nowrap text-ink-2`}>{formatMatchDate(m.date)}</td>
              <td className={TD}><span className="flex items-center gap-2"><span className={`h-4 w-1 rounded-sm ${m.side === 'BLUE' ? 'bg-blue-team' : 'bg-red-team'}`} title={m.side === 'BLUE' ? 'Played on blue side' : 'Played on red side'} /><span>{m.opponent}<span className="block text-xs text-ink-3">{m.side === 'BLUE' ? 'Blue side' : 'Red side'}{m.patch && !m.is_sample ? `, patch ${m.patch}` : ''}</span></span></span></td>
              <td className={TD}>{m.win ? <Tag tone="good">Win</Tag> : <Tag>Loss</Tag>}</td>
              <td className={TD}><span className="flex gap-1">{ROLES.map((role) => {
                const id = m.picks[role]
                return id ? <ChampionPortrait key={role} id={id} size={28} /> : <span key={role} role="img" aria-label={`${ROLE_LABEL[role]} not recorded`} title={`${ROLE_LABEL[role]} not recorded`} className="inline-flex size-7 items-center justify-center rounded-sm border border-line text-xs text-ink-3">?</span>
              })}</span></td>
              <td className={TD}>{m.bans.length ? <span className="flex gap-1">{m.bans.map((id, i) => <ChampionPortrait key={i} id={id} size={24} className="opacity-70" />)}</span> : <span className="text-ink-3">Not recorded</span>}</td>
              <td className={clsx(TD, 'num text-right', m.gold_diff_15 == null ? 'text-ink-3' : m.gold_diff_15 > 0 && 'text-good')}>{formatGold(m.gold_diff_15)}</td>
              <td className={clsx(TD, 'num text-right', m.duration_seconds == null && 'text-ink-3')}>{formatDuration(m.duration_seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TeamPage() {
  const { teamId } = useParams()
  const profile = useProfile(teamId)
  const report = useCreateReport()
  const { name } = useChampions()

  if (profile.isPending) return <Page title="Team"><Loading label="Reading matches" /></Page>
  if (profile.isError) return <Page title="Team" actions={<LinkButton to="/teams">All teams</LinkButton>}><ErrorState error={profile.error} retry={() => void profile.refetch()} /></Page>

  const { team, champions, bans_by, role_flex, preferred_pairs, recent, warnings } = profile.data
  const banned = champions.filter((c) => c.bans_against > 0).sort((a, b) => b.bans_against - a.bans_against).slice(0, BANS)
  const noRole = champions.filter((c) => !Object.keys(c.roles).length)
  const players = playersOf(champions)
  const flex = champions.filter((c) => role_flex.includes(c.champion_id))
  const id = encodeURIComponent(team.id)

  return (
    <Page title={team.name}
      lead={<span className="num flex flex-wrap items-center gap-x-2">{team.is_sample && <SampleTag />}{plural(team.wins, 'win')} in {plural(team.games, 'game')}, last match {formatMatchDate(team.last_match)}. Style: {styleLabel(team.archetype)?.toLowerCase() ?? 'not classified'}.<SaveStar team={team} /></span>}
      actions={<>
        <LinkButton to={`/scouting?team=${id}`}>Macro profile</LinkButton>
        <Button disabled={report.isPending || !team.games} onClick={() => report.mutate(team.id)}><FileText className="size-4" aria-hidden />{report.isPending ? 'Creating report' : 'Create scouting report'}</Button>
        <LinkButton to={`/series?opponent=${id}`} variant="primary"><Swords className="size-4" aria-hidden />Draft against this team</LinkButton>
      </>}>
      <div className="space-y-4">
        <FailureNote error={report.error} />
        <Notices items={warnings.filter((w) => !w.startsWith('Not available from'))} />
        <Panel title="Champion pool" flush actions={<span className="text-xs text-ink-3">Picks in the role and their share of {plural(team.games, 'game')}. Win rate over all of a champion's games.</span>}>
          {champions.length ? (
            <div className="grid grid-cols-1 divide-line sm:grid-cols-2 lg:grid-cols-5 lg:divide-x">
              {ROLES.map((role) => <RolePool key={role} title={ROLE_LABEL[role]} role={role} usage={poolFor(champions, role)} games={team.games} />)}
              {noRole.length > 0 && <RolePool title="Role not recorded" role={null} usage={noRole} games={team.games} />}
            </div>
          ) : <Empty>No picks are recorded for this team.</Empty>}
        </Panel>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          <Panel title="Their bans" flush>
            {bans_by.length ? <BanTable caption="Champions this team bans" share rows={bans_by.slice(0, BANS).map((b) => ({ id: b.champion_id, count: b.count, rate: b.rate }))} /> : <Empty>Bans are not recorded in these matches.</Empty>}
            {bans_by.length > 0 && <p className="border-t border-line px-3.5 py-2 text-xs text-ink-3">Share of the games with recorded bans (n={Math.round(bans_by[0]!.count / bans_by[0]!.rate)}).</p>}
          </Panel>
          <Panel title="Banned against them" flush>
            {banned.length ? <BanTable caption="Champions opponents ban against this team" rows={banned.map((c) => ({ id: c.champion_id, count: c.bans_against, rate: c.bans_against / team.games }))} /> : <Empty>No recorded ban against them hit a champion they play.</Empty>}
            {banned.length > 0 && <p className="border-t border-line px-3.5 py-2 text-xs text-ink-3">Counted over {plural(team.games, 'game')}. Only champions the team has also picked.</p>}
          </Panel>
          <div className="space-y-4">
            <Panel title="Flex picks" flush>
              {flex.length ? <ul>{flex.map((c) => (
                <li key={c.champion_id} className="flex items-center justify-between gap-3 border-b border-line/60 px-3.5 py-2 text-[13px] last:border-0">
                  <Champion id={c.champion_id} /><span className="num text-ink-2">{ROLES.filter((r) => c.roles[r]).map((r) => `${ROLE_LABEL[r]} ${c.roles[r]}`).join(', ')}</span>
                </li>
              ))}</ul> : <p className="px-3.5 py-3 text-[13px] text-ink-3">No champion was played in more than one role.</p>}
            </Panel>
            <Panel title="Frequent pairs" flush>
              {preferred_pairs.length ? <table className="w-full text-[13px]">
                <caption className="sr-only">Champions drafted together at least twice</caption>
                <thead><tr className="border-b border-line"><th scope="col" className={TH}>Drafted together</th><th scope="col" className={`${TH} text-right`}>Games</th><th scope="col" className={`${TH} text-right`}>Won</th></tr></thead>
                <tbody>{preferred_pairs.slice(0, 5).map((p) => (
                  <tr key={p.champion_ids.join()} className="border-b border-line/60 last:border-0">
                    <td className="px-3.5 py-1.5"><span className="flex items-center gap-2"><span aria-hidden className="flex gap-0.5">{p.champion_ids.map((c) => <ChampionPortrait key={c} id={c} size={24} />)}</span>{p.champion_ids.map(name).join(' and ')}</span></td>
                    <td className="num px-3.5 text-right font-medium">{p.count}</td><td className="num px-3.5 text-right text-ink-2">{p.wins}</td>
                  </tr>
                ))}</tbody>
              </table> : <p className="px-3.5 py-3 text-[13px] text-ink-3">No pair was drafted together more than once.</p>}
            </Panel>
          </div>
        </div>

        <Panel title="Players" flush>
          {players.length ? <table className="w-full text-[13px]">
            <caption className="sr-only">Players and the champions they were recorded on</caption>
            <tbody>{players.map((p) => (
              <tr key={p.name} className="border-b border-line/60 last:border-0">
                <th scope="row" className={`${TD} w-44 text-left font-medium`}>{p.name}</th>
                <td className={`${TD} w-24 text-ink-2`}>{p.role ? ROLE_LABEL[p.role] : 'Role unknown'}</td>
                <td className={TD}><span className="flex flex-wrap items-center gap-1">{p.champions.slice(0, 12).map((c) => <ChampionPortrait key={c} id={c} size={26} />)}{p.champions.length > 12 && <span className="num pl-1 text-xs text-ink-3">{p.champions.length - 12} more</span>}</span></td>
                <td className={`${TD} num text-right whitespace-nowrap text-ink-2`}>{plural(p.champions.length, 'champion')}</td>
              </tr>
            ))}</tbody>
          </table> : <Empty>Player names are not recorded in these matches.</Empty>}
        </Panel>

        <Panel title={`Last ${plural(recent.length, 'match', 'matches')}`} flush>{recent.length ? <Recent matches={recent} /> : <Empty>No matches recorded.</Empty>}</Panel>
        <p className="text-[13px] text-ink-3">First objectives, gold and pace are on the <TextLink to={`/scouting?team=${id}`}>macro profile</TextLink>.</p>
      </div>
    </Page>
  )
}
