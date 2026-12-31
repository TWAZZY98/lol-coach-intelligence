import clsx from 'clsx'
import type { ScoutingReport } from '@/api/types'

type Statement = ScoutingReport['sections'][number]['statements'][number]

export const KIND: Record<string, { label: string; mark: string; meaning: string }> = {
  observation: { label: 'Observation', mark: 'bg-ink-2', meaning: 'counted in the matches' },
  hypothesis: { label: 'Hypothesis', mark: 'border border-warn', meaning: 'an interpretation to check' },
  recommendation: { label: 'Recommendation', mark: 'bg-good', meaning: 'something to do' },
}

export const KindMark = ({ kind }: { kind: string }) =>
  <span aria-hidden className={clsx('inline-block size-2 shrink-0 rounded-[1px]', KIND[kind]?.mark ?? 'bg-ink-3')} style={{ printColorAdjust: 'exact' }} />

const EVIDENCE: Record<string, string> = {
  win_rate: 'Win rate', gold_diff_15: 'Gold at 15', early_kill_diff_15: 'Kills minus deaths at 15', first_blood_rate: 'First blood',
  first_dragon_rate: 'First dragon', first_herald_rate: 'First Rift Herald', first_baron_rate: 'First Baron', first_tower_rate: 'First tower',
  dragon_control: 'Dragon control', avg_duration: 'Game length', comeback_rate: 'Wins when behind at 15', lead_conversion: 'Wins when ahead at 15',
  archetype: 'Playing style',
}

/** The sample size has its own column, so it is not repeated in the sentence. */
export const withoutSample = (text: string, n: number | null | undefined) =>
  n == null ? text : text.replace(` (n=${n})`, '').replace(`(n=${n}, `, '(')

/** One statement of a report. Its kind is always written out, so a guess never reads like a fact. */
export function StatementRow({ statement, championName }: { statement: Statement; championName: (id: string) => string }) {
  const { kind, text, n, evidence } = statement
  return (
    <li className="grid break-inside-avoid grid-cols-[122px_1fr_56px] gap-x-3 border-b border-line/60 py-2 last:border-0">
      <span className="flex items-baseline gap-2 text-[13px] text-ink-2"><KindMark kind={kind} />{KIND[kind]?.label ?? kind}</span>
      <div>
        <p className={clsx(kind === 'recommendation' && 'font-medium', kind === 'hypothesis' && 'italic')}>{withoutSample(text, n)}</p>
        {kind !== 'observation' && evidence.length > 0 && <p className="mt-0.5 text-xs text-ink-3">Based on: {evidence.map((e) => EVIDENCE[e] ?? championName(e)).join(', ')}</p>}
      </div>
      <span className="num text-right text-[13px] text-ink-3">{n != null && `n=${n}`}</span>
    </li>
  )
}
