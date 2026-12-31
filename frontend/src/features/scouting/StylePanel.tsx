import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { TeamProfile } from '@/api/types'
import { Panel, Tag } from '@/components/ui'
import { NO_DATA, parseEvidence, STYLE_LABEL } from './format'

const CATEGORIES = Object.keys(STYLE_LABEL).filter((key) => key !== 'balanced')

export const ConfidenceTag = ({ level }: { level: string }) => (
  <Tag tone={level === 'high' ? 'good' : level === 'low' ? 'warn' : 'neutral'}
    title="Depends on the number of games and on how many of the signals have data">
    {level[0]!.toUpperCase() + level.slice(1)} confidence
  </Tag>
)

/** The playing style with every category score. A row opens to show the measurements behind it. */
export function StylePanel({ profile, other, className }: { profile: TeamProfile; other?: TeamProfile; className?: string }) {
  const { archetype, team } = profile
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  if (!archetype) {
    return (
      <Panel title="Playing style" className={className}>
        <p className="text-ink-2">Not classified. {profile.warnings.find((w) => w.startsWith('No strategic classification'))?.replace('No strategic classification: ', 'Reason: ')}</p>
      </Panel>
    )
  }
  const scores = new Map(archetype.scores.map((s) => [s.key, s]))
  const rivals = new Map(other?.archetype?.scores.map((s) => [s.key, s]))
  const bar = scores.get('balanced')?.score
  const keys = [...archetype.scores.map((s) => s.key).filter((k) => k !== 'balanced'), ...CATEGORIES.filter((k) => !scores.has(k))]
  const firstKey = keys[0]

  return (
    <Panel title="Playing style" className={className} actions={<span className="num text-xs text-ink-3">{team.games} games</span>}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-lg leading-tight font-semibold">{archetype.label}</p>
        <ConfidenceTag level={archetype.confidence} />
        {other && <p className="text-[13px] text-ink-2">{other.team.name}: {other.archetype?.label ?? 'not classified'}</p>}
      </div>
      <p className="mt-1.5 max-w-[78ch] text-[13px] text-ink-2">{archetype.explanation.split(' Strongest signals:')[0]}</p>

      <ul className="mt-3 border-t border-line">
        {keys.map((key) => {
          const score = scores.get(key)
          const rival = rivals.get(key)
          const open = toggled[key] ?? key === firstKey
          if (!score) {
            return (
              <li key={key} className="grid grid-cols-[132px_1fr] items-center gap-3 border-b border-line/60 py-2 pl-5 text-[13px]">
                <span className="text-ink-2">{STYLE_LABEL[key]}</span><span className="text-ink-3">{NO_DATA}. Too few of its signals are recorded.</span>
              </li>
            )
          }
          return (
            <li key={key} className="border-b border-line/60 last:border-0">
              <button type="button" aria-expanded={open} onClick={() => setToggled({ ...toggled, [key]: !open })}
                className="grid w-full grid-cols-[14px_112px_1fr_64px] items-center gap-x-2 rounded-sm py-1.5 text-left text-[13px] hover:bg-raised/60">
                <ChevronRight className={clsx('size-3.5 text-ink-3 transition-transform', open && 'rotate-90')} aria-hidden />
                <span className={key === archetype.key ? 'font-medium' : 'text-ink-2'}>{score.label}</span>
                <span aria-hidden className="relative h-5">
                  <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
                  <span className={clsx('absolute top-1/2 left-0 h-2 -translate-y-1/2 rounded-r-sm', key === archetype.key ? 'bg-good' : 'bg-ink-3')} style={{ width: `${score.score}%` }} />
                  {bar != null && <span className="absolute inset-y-0 border-l border-dashed border-ink-2" style={{ left: `${bar}%` }} />}
                  {rival && <span className="absolute top-1/2 size-2.5 -translate-1/2 rounded-full border-2 border-ink-2 bg-panel" style={{ left: `${rival.score}%` }} />}
                </span>
                <span className="num text-right font-medium">{Math.round(score.score)}{rival && <span className="font-normal text-ink-2"> / {Math.round(rival.score)}</span>}</span>
              </button>
              {open && (
                <table className="mb-2.5 ml-[22px] w-[calc(100%-22px)] text-[13px]">
                  <caption className="sr-only">Evidence for {score.label}</caption>
                  <thead>
                    <tr className="text-xs text-ink-3">
                      <th scope="col" className="py-1 text-left font-medium">Signal</th>
                      <th scope="col" className="w-20 py-1 text-right font-medium">Measured</th>
                      <th scope="col" className="w-14 py-1 text-right font-medium">n</th>
                      <th scope="col" className="w-24 py-1 text-right font-medium">Points of 100</th>
                    </tr>
                  </thead>
                  <tbody className="text-ink-2">
                    {score.evidence.map(parseEvidence).map((e) => e.n == null
                      ? <tr key={e.label}><td colSpan={4} className="py-0.5">{e.label}</td></tr>
                      : (
                        <tr key={e.label}>
                          <td className="py-0.5 pr-3">{e.label}</td>
                          {e.value == null
                            ? <td colSpan={3} className="py-0.5 text-right text-ink-3">{NO_DATA}, left out</td>
                            : <><td className="num py-0.5 text-right text-ink">{e.value}</td><td className="num py-0.5 text-right">{e.n}</td><td className="num py-0.5 text-right">{e.signal}</td></>}
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-2.5 text-xs text-ink-3">
        {bar != null && `Dashed line at ${Math.round(bar)}: the score a category needs to stand out. `}
        Reference ranges and champion ratings are curated coaching judgement.
      </p>
    </Panel>
  )
}
