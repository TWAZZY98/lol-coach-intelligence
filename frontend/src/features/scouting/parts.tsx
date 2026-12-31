/** Building blocks shared by the scouting, team, report and dashboard pages. */
import clsx from 'clsx'
import { AlertTriangle, Star } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useChampions } from '@/api/champions'
import type { Stat, TeamSummary } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button } from '@/components/ui'
import { formatInterval, formatRate, formatSample, formatStat, NO_DATA } from './format'
import { useSaveTeam } from './queries'

const LINK_BUTTON = {
  primary: 'bg-accent text-page hover:bg-white',
  secondary: 'border border-line bg-raised text-ink hover:border-line-strong',
}

export const LinkButton = ({ to, variant = 'secondary', children }:
  { to: string; variant?: keyof typeof LINK_BUTTON; children: ReactNode }) => (
  <Link to={to} className={clsx('inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors', LINK_BUTTON[variant])}>
    {children}
  </Link>
)

export const TextLink = ({ to, children, className }: { to: string; children: ReactNode; className?: string }) =>
  <Link to={to} className={clsx('font-medium text-ink underline decoration-line-strong underline-offset-3 hover:decoration-ink', className)}>{children}</Link>

export const TH = 'px-3.5 py-2 text-left text-xs font-medium whitespace-nowrap text-ink-3'
export const TD = 'px-3.5 py-2 align-middle'

/** A value, or the words "No data" with the reason. A measured zero is shown as 0. */
export function StatValue({ stat, className }: { stat: Pick<Stat, 'key' | 'unit' | 'value' | 'note'>; className?: string }) {
  if (stat.value == null) return <span className="text-[13px] font-normal text-ink-3" title={stat.note ?? 'The imported matches do not carry this.'}>{NO_DATA}</span>
  return <span className={clsx('num font-medium', className)}>{formatStat(stat)}</span>
}

export interface Lane { stat: Stat; hollow?: boolean; color?: string }

/** Rates from 0 to 100%: the dot is the measured rate, the band its 95% interval, the tick marks 50%. */
export function IntervalBar({ lanes }: { lanes: Lane[] }) {
  return (
    <span role="img" className="relative block w-full"
      aria-label={lanes.map(({ stat }) => stat.value == null ? NO_DATA
        : `${formatRate(stat.value)}${stat.ci_low != null ? `, 95% interval ${formatInterval(stat)}` : ''}`).join('; ')}>
      <span className="absolute inset-y-0 left-1/2 w-px bg-line-strong" />
      {lanes.map(({ stat, hollow, color }, i) => (
        <span key={i} className="relative block h-5" title={stat.ci_low != null ? `95% interval ${formatInterval(stat)}` : undefined}>
          <span className="absolute top-1/2 h-px w-full bg-line" />
          {stat.ci_low != null && stat.ci_high != null && (
            <span className={clsx('absolute top-1/2 h-1.5 -translate-y-1/2 rounded-sm', !color && (hollow ? 'bg-ink-3/35' : 'bg-ink-3/60'))}
              style={{ left: `${stat.ci_low * 100}%`, width: `${(stat.ci_high - stat.ci_low) * 100}%`, background: color, opacity: color ? 0.4 : undefined }} />
          )}
          {stat.value != null && (
            <span className={clsx('absolute top-1/2 size-2.5 -translate-1/2 rounded-full', hollow ? 'border-2 border-ink-2 bg-panel' : 'bg-ink')}
              style={{ left: `${stat.value * 100}%`, background: hollow ? undefined : color }} />
          )}
        </span>
      ))}
    </span>
  )
}

export const BarScale = () => (
  <span aria-hidden className="num relative flex h-4 justify-between text-xs font-normal text-ink-3">
    <span>0%</span><span className="absolute left-1/2 -translate-x-1/2">50%</span><span>100%</span>
  </span>
)

/** Aligned statistics, optionally with interval bars and with a second team below each value. */
export function StatTable({ stats, other, bars, caption }:
  { stats: Stat[]; other?: Stat[]; bars?: boolean; caption: string }) {
  const second = new Map(other?.map((s) => [s.key, s]))
  return (
    <table className="w-full table-fixed text-[13px]">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col className={bars ? 'w-[31%]' : undefined} />{bars && <col />}
        <col className="w-[76px]" /><col className="w-[86px]" />
      </colgroup>
      <thead>
        <tr className="border-b border-line">
          <th scope="col" className={TH}><span className="sr-only">Statistic</span></th>
          {bars && <th scope="col" className="py-2"><BarScale /><span className="sr-only">Interval</span></th>}
          <th scope="col" className={clsx(TH, 'text-right')}>Value</th>
          <th scope="col" className={clsx(TH, 'text-right')}>Games (n)</th>
        </tr>
      </thead>
      <tbody>
        {stats.map((stat) => {
          const rival = second.get(stat.key)
          const pair = rival ? [stat, rival] : [stat]
          return (
            <tr key={stat.key} className="border-b border-line/60 last:border-0">
              <th scope="row" className={clsx(TD, 'text-left font-normal text-ink-2')}>
                {stat.label.replace(' (team-fighting proxy)', '')}
                {stat.note && (!bars || stat.value == null) && <span className="block text-xs leading-snug text-ink-3">{stat.note}</span>}
              </th>
              {bars && <td className="py-1"><IntervalBar lanes={pair.map((s, i) => ({ stat: s, hollow: i === 1 }))} /></td>}
              <td className={clsx(TD, 'text-right')}>{pair.map((s, i) => <span key={i} className={clsx('block leading-5', i === 1 && 'text-ink-2')}><StatValue stat={s} /></span>)}</td>
              <td className={clsx(TD, 'num text-right text-xs text-ink-3')}>{pair.map((s, i) => <span key={i} className="block leading-5">{formatSample(s)}</span>)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function Champion({ id, size = 26, strong, note }: { id: string; size?: number; strong?: boolean; note?: ReactNode }) {
  const { name } = useChampions()
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span aria-hidden className="inline-flex"><ChampionPortrait id={id} size={size} /></span>
      <span className="min-w-0 leading-tight">
        <span className={clsx('block truncate', strong && 'font-medium')}>{name(id)}</span>
        {note && <span className="block text-xs text-ink-3">{note}</span>}
      </span>
    </span>
  )
}

export function SaveStar({ team }: { team: Pick<TeamSummary, 'id' | 'name' | 'saved'> }) {
  const save = useSaveTeam()
  const saved = save.isPending ? save.variables.saved : team.saved
  return (
    <button type="button" aria-pressed={saved} aria-label={`Save ${team.name}`} onClick={() => save.mutate({ id: team.id, saved: !saved })}
      title={save.isError ? 'Could not be saved. Try again.' : saved ? 'Saved opponent' : 'Save as an opponent'}
      className="inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-raised hover:text-ink">
      <Star className={clsx('size-4', saved && 'fill-ink text-ink', save.isError && 'text-warn')} aria-hidden />
    </button>
  )
}

/** Asks once more before something is deleted, in place. */
export function ConfirmButton({ label, question, confirm = 'Delete', pending, onConfirm }:
  { label: ReactNode; question: string; confirm?: string; pending?: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) return <Button variant="ghost" disabled={pending} onClick={() => setAsking(true)}>{label}</Button>
  return (
    <span role="group" aria-label={question} className="inline-flex items-center gap-2 text-left text-[13px] text-ink-2"
      onKeyDown={(e) => e.key === 'Escape' && setAsking(false)}>
      <span className="whitespace-nowrap">{question}</span>
      <Button variant="danger" autoFocus disabled={pending} onClick={() => { setAsking(false); onConfirm() }}>{confirm}</Button>
      <Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
    </span>
  )
}

export function Notices({ items }: { items: string[] }) {
  if (!items.length) return null
  return (
    <ul className="space-y-1 text-[13px] text-ink-2">
      {items.map((text) => (
        <li key={text} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />{text}</li>
      ))}
    </ul>
  )
}

export const FailureNote = ({ error }: { error: unknown }) => !error ? null : (
  <p role="alert" className="flex items-start gap-2 text-[13px] text-warn">
    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />{error instanceof Error ? error.message : 'Something went wrong.'}
  </p>
)
