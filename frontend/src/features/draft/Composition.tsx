import clsx from 'clsx'
import { AlertTriangle, CircleAlert, CircleCheck } from 'lucide-react'
import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, ROLES, type CompEvaluation, type DraftEvaluation, type GameState } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Empty, ErrorState, Loading, Tag } from '@/components/ui'
import type { useEvaluation } from './hooks'
import { PLAYSTYLE_LABEL, type Playstyle } from './logic'

export function Composition({ game, evaluation }: { game: GameState; evaluation: ReturnType<typeof useEvaluation> }) {
  const { data, isPending, error, refetch, isPlaceholderData } = evaluation
  if (isPending) return <Loading label="Scoring compositions" />
  if (!data) return <ErrorState error={error} retry={() => void refetch()} />
  if (!data.blue.champion_count && !data.red.champion_count) return <Empty>Composition scores appear with the first pick.</Empty>
  return (
    <div className={clsx('flex flex-col divide-y divide-line transition-opacity [&>*]:px-3 [&>*]:py-3', isPlaceholderData && 'opacity-60')}>
      <header className="grid grid-cols-2 gap-3">
        <Total comp={data.blue} name={game.blue.name} />
        <Total comp={data.red} name={game.red.name} right />
      </header>
      <Components data={data} />
      <Damage data={data} names={[game.blue.name, game.red.name]} />
      <Curve data={data} names={[game.blue.name, game.red.name]} />
      <Findings data={data} names={[game.blue.name, game.red.name]} />
      {game.phase !== 'COMPLETE' && <Lanes data={data} />}
      <Synergies data={data} />
      <p className="text-xs text-ink-3">{data.disclaimer}</p>
    </div>
  )
}

const Block = ({ title, children }: { title: string; children: React.ReactNode }) =>
  <section><h3 className="mb-1.5 text-[13px] font-semibold">{title}</h3>{children}</section>

function Total({ comp, name, right }: { comp: CompEvaluation; name: string; right?: boolean }) {
  return (
    <div className={clsx('min-w-0 border-t-2 pt-1.5', right ? 'border-red-team text-right' : 'border-blue-team')}>
      <div className="truncate text-xs text-ink-2">{name}</div>
      <div className="font-display text-3xl leading-tight font-semibold">{comp.total?.toFixed(0) ?? '-'}</div>
      <div className={clsx('mt-1 flex flex-wrap gap-1', right && 'justify-end')}>
        {comp.identity.map((p) => <Tag key={p}>{PLAYSTYLE_LABEL[p as Playstyle] ?? p}</Tag>)}
      </div>
    </div>
  )
}

/** Bars grow outwards from the label, so a longer side is a stronger side. */
function Components({ data }: { data: DraftEvaluation }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Block title="Score by component">
      <ul>
        {data.blue.components.map((b) => {
          const r = data.red.components.find((c) => c.key === b.key)
          return (
            <li key={b.key}>
              <button type="button" aria-expanded={open === b.key} onClick={() => setOpen(open === b.key ? null : b.key)}
                className="num grid h-[22px] w-full grid-cols-[24px_1fr_104px_1fr_24px] items-center gap-1.5 rounded-sm text-xs hover:bg-raised">
                <Value c={b} /><Half c={b} side="BLUE" />
                <span className="truncate text-center text-ink-2">{b.label}</span>
                <Half c={r} side="RED" /><Value c={r} right />
              </button>
              {open === b.key && (
                <div className="mb-1 grid grid-cols-2 gap-3 pb-1 text-xs text-ink-2">
                  <p className="border-l-2 border-blue-team pl-2">{b.explanation}</p>
                  <p className="border-l-2 border-red-team pl-2">{r?.explanation}</p>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Block>
  )
}

type Comp = CompEvaluation['components'][number] | undefined
/** Weight 0 means the component could not be judged yet, so its 0 is not a score. */
const Value = ({ c, right }: { c: Comp; right?: boolean }) => (
  <span className={clsx(!right && 'text-right', c?.weight ? 'font-medium' : 'text-ink-3')}>
    {c?.weight ? c.score.toFixed(0) : <><span aria-hidden>-</span><span className="sr-only">not known yet</span></>}
  </span>
)
const Half = ({ c, side }: { c: Comp; side: 'BLUE' | 'RED' }) => (
  <span aria-hidden className={clsx('flex h-1.5 bg-line', side === 'BLUE' && 'justify-end')}>
    {!!c?.weight && <i className={clsx('h-full transition-[width] duration-200', side === 'BLUE' ? 'rounded-l-xs bg-blue-team' : 'rounded-r-xs bg-red-team')} style={{ width: `${c.score}%` }} />}
  </span>
)

function Damage({ data, names }: { data: DraftEvaluation; names: string[] }) {
  return (
    <Block title="Damage split">
      <div className="flex flex-col gap-1.5">
        {[data.blue, data.red].map((comp, i) => {
          const physical = Math.round((comp.damage.physical ?? 0) * 100)
          return (
            <div key={comp.side} className="num flex items-center gap-2 text-xs">
              <span className="w-24 truncate text-ink-2">{names[i]}</span>
              {comp.champion_count ? <>
                <span className="w-20">{physical}% physical</span>
                <span aria-hidden className="flex h-2 flex-1 gap-0.5"><i className="bg-ink-2" style={{ width: `${physical}%` }} /><i className="flex-1 bg-line-strong" /></span>
                <span className="w-16 text-right">{100 - physical}% magic</span>
              </> : <span className="text-ink-3">No picks yet</span>}
            </div>
          )
        })}
      </div>
    </Block>
  )
}

function Curve({ data, names }: { data: DraftEvaluation; names: string[] }) {
  const blue = data.blue.champion_count > 0, red = data.red.champion_count > 0
  const rows = (['early', 'mid', 'late'] as const).map((key) => ({
    stage: { early: 'Early', mid: 'Mid', late: 'Late' }[key],
    blue: blue ? data.blue.power_curve[key] : null, red: red ? data.red.power_curve[key] : null,
  }))
  const teams = [{ key: 'blue', name: names[0], color: 'var(--color-blue-team)' }, { key: 'red', name: names[1], color: 'var(--color-red-team)' }] as const
  return (
    <Block title="Power by game stage">
      <div aria-hidden className="h-24">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 6, right: 10, bottom: 4, left: 10 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis dataKey="stage" hide />
            <YAxis domain={[0, 100]} ticks={[0, 50, 100]} hide />
            <Tooltip cursor={{ stroke: 'var(--color-line-strong)' }} formatter={(v) => Number(v).toFixed(0)}
              contentStyle={{ background: 'var(--color-raised)', border: '1px solid var(--color-line-strong)', borderRadius: 5, fontSize: 12, padding: '4px 8px' }}
              itemStyle={{ color: 'var(--color-ink)', padding: 0 }} labelStyle={{ color: 'var(--color-ink-2)' }} />
            {teams.map((t) => (
              <Line key={t.key} dataKey={t.key} name={t.name} stroke={t.color} strokeWidth={2} isAnimationActive={false}
                dot={{ r: 4, fill: t.color, stroke: 'var(--color-panel)', strokeWidth: 2 }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <table className="num w-full table-fixed text-xs">
        <thead><tr className="text-ink-3">{rows.map((r, i) => <th key={r.stage} className={clsx('font-normal', ['text-left', 'text-center', 'text-right'][i])}>{r.stage}</th>)}</tr></thead>
        <tbody>
          {teams.map((t) => (
            <tr key={t.key}>
              {rows.map((r, i) => (
                <td key={r.stage} className={['text-left', 'text-center', 'text-right'][i]}>
                  <i aria-hidden className="mr-1 inline-block h-0.5 w-2.5 align-middle" style={{ background: t.color }} /><span className="sr-only">{t.name} </span>{r[t.key]?.toFixed(0) ?? '-'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Block>
  )
}

const SEVERITY = {
  good: { icon: CircleCheck, tone: 'text-good', label: 'Strength' },
  warning: { icon: AlertTriangle, tone: 'text-warn', label: 'Warning' },
  critical: { icon: CircleAlert, tone: 'text-warn', label: 'Critical' },
}

function Findings({ data, names }: { data: DraftEvaluation; names: string[] }) {
  return (
    <Block title="Findings">
      {[data.blue, data.red].map((comp, i) => (
        <div key={comp.side} className={clsx('mb-2 border-l-2 pl-2.5', i ? 'border-red-team' : 'border-blue-team')}>
          <h4 className="text-xs text-ink-2">{names[i]}</h4>
          <ul className="flex flex-col gap-1 text-[13px] leading-snug">
            {comp.findings.map((f) => {
              const s = SEVERITY[f.severity as keyof typeof SEVERITY] ?? SEVERITY.warning
              return <li key={f.text} className="flex gap-1.5"><s.icon aria-label={s.label} className={clsx('mt-0.5 size-3.5 shrink-0', s.tone)} /><span className={clsx(f.severity === 'critical' && 'font-semibold')}>{f.text}</span></li>
            })}
            {!comp.findings.length && <li className="text-ink-3">Nothing stands out yet.</li>}
          </ul>
        </div>
      ))}
    </Block>
  )
}

export function Lanes({ data }: { data: DraftEvaluation }) {
  const { name } = useChampions()
  const lanes = ROLES.map((r) => data.matchups.find((m) => m.role === r)).filter((m) => m != null)
  if (!lanes.length) return null
  return (
    <Block title="Lane matchups">
      <ul className="flex flex-col gap-2">
        {lanes.map((m) => {
          const even = Math.abs(m.advantage) < 0.5
          return (
            <li key={m.role} className="text-xs">
              <div className="flex items-center gap-1.5">
                <span className="w-12 text-ink-3">{ROLE_LABEL[m.role]}</span>
                <ChampionPortrait id={m.blue} size={22} />
                <span className={clsx('flex-1 truncate', !even && m.advantage > 0 && 'font-semibold')}>{name(m.blue)}</span>
                <Tag tone={even ? 'neutral' : m.advantage > 0 ? 'blue' : 'red'}>{even ? 'Even' : `${m.advantage > 0 ? 'Blue' : 'Red'} +${Math.abs(m.advantage).toFixed(1)}`}</Tag>
                <span className={clsx('flex-1 truncate text-right', !even && m.advantage < 0 && 'font-semibold')}>{name(m.red)}</span>
                <ChampionPortrait id={m.red} size={22} />
              </div>
              <p className="mt-0.5 pl-[54px] text-ink-2">{m.reason}</p>
            </li>
          )
        })}
      </ul>
    </Block>
  )
}

function Synergies({ data }: { data: DraftEvaluation }) {
  const { name } = useChampions()
  const pairs = [data.blue, data.red].flatMap((c) => c.synergies.filter((s) => s.curated).slice(0, 3).map((s) => ({ ...s, side: c.side })))
  if (!pairs.length) return null
  return (
    <Block title="Synergies">
      <ul className="flex flex-col gap-2">
        {pairs.map((p) => (
          <li key={p.side + p.a + p.b} className={clsx('flex items-center gap-2 border-l-2 pl-2 text-xs', p.side === 'BLUE' ? 'border-blue-team' : 'border-red-team')}>
            <span className="flex shrink-0 gap-px"><ChampionPortrait id={p.a} size={24} /><ChampionPortrait id={p.b} size={24} /></span>
            <span className="min-w-0"><b className="font-semibold">{name(p.a)} + {name(p.b)}</b><span className="block text-ink-2">{p.reason}</span></span>
          </li>
        ))}
      </ul>
    </Block>
  )
}
