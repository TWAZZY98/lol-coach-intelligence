import clsx from 'clsx'
import { AlertTriangle, X } from 'lucide-react'
import { useState } from 'react'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, ROLES, type GameState, type Recommendation, type Role, type SeriesState } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button, Empty, ErrorState, Loading, SampleTag, Select } from '@/components/ui'
import { Segmented, Tip } from './bits'
import { useRecommendations } from './hooks'
import { sideOf, teamOn } from './logic'

export const MAX_COMPARE = 4

interface Props {
  series: SeriesState
  game: GameState
  selected: string | null
  compare: string[]
  onSelect: (id: string) => void
  onCommit: (id: string) => void
  onCompare: (id: string) => void
  onClearCompare: () => void
}

export function Suggestions({ series, game, selected, compare, onSelect, onCommit, onCompare, onClearCompare }: Props) {
  const [role, setRole] = useState<Role | null>(null)
  const [ahead, setAhead] = useState(false)
  const [comparing, setComparing] = useState(false)
  const step = game.current_step
  const enabled = !!step && game.editable
  const ourSide = sideOf(game, 'US')
  const ourPick = step?.type === 'PICK' && step.side === ourSide
  const planning = ahead && !ourPick
  const side = planning ? ourSide : undefined
  const list = useRecommendations(series, game.number, { enabled, role: role ?? undefined, side, limit: 12 })

  if (!step) return <Empty>The draft is complete. See the composition for the result.</Empty>
  if (!enabled) return <Empty>{game.locked_reason}</Empty>
  const data = list.data
  const picker = teamOn(game, planning ? ourSide : step.type === 'BAN' ? (step.side === 'BLUE' ? 'RED' : 'BLUE') : step.side)
  const expanded = data?.items.some((i) => i.champion_id === selected) ? selected : data?.items[0]?.champion_id
  const showCompare = comparing && compare.length >= 2

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-line px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <Segmented label="Suggest for" value={planning ? 'ahead' : 'now'} onChange={(v) => setAhead(v === 'ahead')}
            options={[{ value: 'now', label: step.type === 'BAN' ? 'This ban' : 'This pick' }, { value: 'ahead', label: 'Our next pick', disabled: ourPick }]} />
          <Select aria-label="Suggestion role" className="h-7! w-28" value={role ?? ''} onChange={(e) => setRole((e.target.value || null) as Role | null)}>
            <option value="">Any role</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-2">
          {!planning && step.type === 'BAN' && <span>Scored as a pick for {picker.name}.</span>}
          {data?.opponent_used ? <><span>Uses {data.opponent_name} match history.</span>{data.opponent_is_sample && <SampleTag />}</>
            : data && <span>No scouted opponent linked, so this uses champion ratings only.</span>}
        </p>
      </div>

      <div className="relative min-h-0 flex-1 overflow-y-auto" aria-busy={list.isFetching}>
        {showCompare ? <Compare series={series} game={game} champions={compare} side={side} role={role} onSelect={onSelect} onRemove={onCompare} />
          : list.isPending ? <Loading label="Scoring champions" />
            : list.error && !data ? <ErrorState error={list.error} retry={() => void list.refetch()} />
              : !data?.items.length ? <Empty>{role ? `No open ${ROLE_LABEL[role].toLowerCase()} pick to suggest here.` : 'No champion to suggest here.'}</Empty>
                : (
                  <ol className={clsx('transition-opacity', list.isPlaceholderData && 'opacity-60')}>
                    {data.items.map((item, i) => (
                      <SuggestionRow key={item.champion_id} item={item} rank={i + 1} expanded={item.champion_id === expanded}
                        selected={item.champion_id === selected} compared={compare.includes(item.champion_id)}
                        compareFull={compare.length >= MAX_COMPARE} onSelect={() => onSelect(item.champion_id)}
                        onCommit={() => !planning && !list.isPlaceholderData && onCommit(item.champion_id)} onCompare={() => onCompare(item.champion_id)} />
                    ))}
                    <li className="px-3 py-3 text-xs text-ink-3">Scores run 0 to 100 and 50 is neutral. They rank options on paper and do not predict who wins.</li>
                  </ol>
                )}
      </div>

      {compare.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5 border-t border-line bg-raised px-3 py-2">
          {compare.map((id) => <ChampionPortrait key={id} id={id} size={24} />)}
          <span className="flex-1 text-xs text-ink-2">{compare.length < 2 ? 'Add one more to compare' : ''}</span>
          <Button variant="ghost" className="h-7!" onClick={() => { setComparing(false); onClearCompare() }}>Clear</Button>
          <Button className="h-7!" disabled={compare.length < 2} onClick={() => setComparing(!showCompare)}>{showCompare ? 'Back to list' : `Compare ${compare.length}`}</Button>
        </div>
      )}
    </div>
  )
}

interface RowProps {
  item: Recommendation; rank: number; expanded: boolean; selected: boolean; compared: boolean; compareFull: boolean
  onSelect: () => void; onCommit: () => void; onCompare: () => void
}

export function SuggestionRow({ item, rank, expanded, selected, compared, compareFull, onSelect, onCommit, onCompare }: RowProps) {
  const { name } = useChampions()
  const label = name(item.champion_id)
  return (
    <li className={clsx('border-b border-line', selected && 'bg-raised')}>
      <div className="flex items-center gap-2 pr-3">
        <button type="button" aria-expanded={expanded} aria-pressed={selected} onClick={onSelect} onDoubleClick={onCommit}
          className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left focus-visible:-outline-offset-2">
          <span className="num w-4 shrink-0 text-right text-xs text-ink-3">{rank}</span>
          <ChampionPortrait id={item.champion_id} size={38} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-1.5">
              <b className="truncate text-[13px] font-semibold">{label}</b>
              {item.role && <span className="text-xs text-ink-2">{ROLE_LABEL[item.role]}</span>}
              {item.warnings.length > 0 && !expanded && <AlertTriangle className="size-3 shrink-0 self-center text-warn" aria-label="Has a warning" />}
            </span>
            {!expanded && <span className="block truncate text-xs text-ink-2">{item.reasons[0] ?? 'Nothing stands out yet'}</span>}
          </span>
          <span className="num font-display text-xl leading-none font-semibold" aria-label={`Score ${item.score.toFixed(0)}`}>{item.score.toFixed(0)}</span>
        </button>
        <Tip side="left" text={compareFull && !compared ? `Up to ${MAX_COMPARE} champions` : 'Compare side by side'}>
          <input type="checkbox" aria-label={`Compare ${label}`} checked={compared} disabled={compareFull && !compared} onChange={onCompare} className="size-4 accent-accent" />
        </Tip>
      </div>
      {expanded && (
        <div className="flex flex-col gap-2.5 px-3 pb-3">
          <ul className="flex flex-col gap-1 text-[13px] leading-snug">
            {item.reasons.map((r) => <li key={r} className="flex gap-2"><i aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-good" />{r}</li>)}
            {item.warnings.map((w) => <li key={w} className="flex gap-1.5"><AlertTriangle aria-label="Warning" className="mt-0.5 size-3.5 shrink-0 text-warn" />{w}</li>)}
          </ul>
          <Breakdown parts={item.parts} />
        </div>
      )}
    </li>
  )
}

/** Every part of the score. A part without information shows no bar, because its 50 is a placeholder. */
export function Breakdown({ parts }: { parts: Recommendation['parts'] }) {
  return (
    <table className="w-full text-xs">
      <thead className="sr-only"><tr><th>Part</th><th>Weight</th><th>Score</th></tr></thead>
      <tbody>
        {parts.map((p) => (
          <tr key={p.key} title={p.explanation}>
            <th scope="row" className="h-5 w-24 text-left font-normal text-ink-2">{p.label}</th>
            <td className="num w-10 text-ink-3">{Math.round(p.weight * 100)}%</td>
            {p.informed ? <>
              <td><Bar value={p.score} /></td>
              <td className="num w-8 text-right font-medium">{p.score.toFixed(0)}</td>
            </> : <td colSpan={2} className="text-right text-ink-3">No information yet</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** 0-100 with a tick at the neutral 50. */
const Bar = ({ value }: { value: number }) => (
  <span aria-hidden className="relative block h-1.5 bg-line">
    <i className="absolute inset-y-0 left-0 rounded-r-xs bg-ink-2" style={{ width: `${value}%` }} />
    <i className="absolute -inset-y-0.5 left-1/2 w-px bg-ink-3" />
  </span>
)

function Compare({ series, game, champions, side, role, onSelect, onRemove }: {
  series: SeriesState; game: GameState; champions: string[]; side?: 'BLUE' | 'RED'; role: Role | null
  onSelect: (id: string) => void; onRemove: (id: string) => void
}) {
  const { name } = useChampions()
  const { data, isPending, error, refetch } = useRecommendations(series, game.number, { enabled: true, side, role: role ?? undefined, champions })
  if (isPending) return <Loading label="Comparing" />
  if (error && !data) return <ErrorState error={error} retry={() => void refetch()} />
  const found = champions.map((id) => data.items.find((i) => i.champion_id === id))
  const scores = found.map((f) => f?.score ?? -1)
  const parts = found.find(Boolean)?.parts ?? []
  return (
    <div className="p-3">
      <table className="w-full table-fixed text-xs">
        <thead>
          <tr>
            <th className="w-20"><span className="sr-only">Part</span></th>
            {champions.map((id) => (
              <th key={id} scope="col" className="pb-2 align-top font-medium">
                <div className="flex flex-col items-center gap-1">
                  <button type="button" onClick={() => onSelect(id)} aria-label={`Select ${name(id)}`}><ChampionPortrait id={id} size={40} /></button>
                  <span className="w-full truncate text-center">{name(id)}</span>
                  <button type="button" aria-label={`Remove ${name(id)} from comparison`} onClick={() => onRemove(id)} className="text-ink-3 hover:text-ink"><X className="size-3.5" /></button>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:border-t [&_td]:border-line [&_td]:py-1.5 [&_td]:text-center [&_th]:text-left">
          <tr>
            <th scope="row" className="border-t border-line font-medium">Overall</th>
            {found.map((f, i) => (
              <td key={champions[i]} className={clsx('num font-display text-xl leading-none font-semibold', scores[i] === Math.max(...scores) ? 'text-ink' : 'text-ink-3')}>
                {f ? f.score.toFixed(0) : <span className="font-sans text-xs font-normal">Not usable here</span>}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className="border-t border-line font-normal text-ink-2">Role</th>
            {found.map((f, i) => <td key={champions[i]}>{f?.role ? ROLE_LABEL[f.role] : '-'}</td>)}
          </tr>
          {parts.map((p) => {
            const row = found.map((f) => f?.parts.find((x) => x.key === p.key))
            const best = Math.max(...row.map((x) => (x?.informed ? x.score : -1)))
            return (
              <tr key={p.key}>
                <th scope="row" className="border-t border-line font-normal text-ink-2">{p.label}<span className="num block text-ink-3">{Math.round(p.weight * 100)}%</span></th>
                {row.map((x, i) => (
                  <td key={champions[i]} title={x?.explanation} className={clsx('num', x?.informed && x.score === best ? 'font-semibold text-ink' : 'text-ink-3')}>
                    {!x ? '-' : x.informed ? <>{x.score.toFixed(0)}<span className="mx-auto mt-1 block w-10"><Bar value={x.score} /></span></> : 'No info yet'}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      <ul className="mt-3 flex flex-col gap-2 text-[13px] leading-snug">
        {found.map((f) => f && (
          <li key={f.champion_id}><b className="font-semibold">{name(f.champion_id)}.</b> <span className="text-ink-2">{f.reasons[0] ?? 'Nothing stands out yet'}</span>
            {f.warnings[0] && <span className="flex gap-1.5 text-ink-2"><AlertTriangle aria-label="Warning" className="mt-0.5 size-3.5 shrink-0 text-warn" />{f.warnings[0]}</span>}</li>
        ))}
      </ul>
    </div>
  )
}
