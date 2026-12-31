import clsx from 'clsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { TeamSummary } from '@/api/types'
import { Empty, ErrorState, Loading, SampleTag } from '@/components/ui'
import { formatRecord, plural, styleLabel } from '../scouting/format'
import { useClusters } from '../scouting/queries'
import { placeTeams } from './map'

const HEIGHT = 300
const LABEL = {
  right: 'left-full top-1/2 -translate-y-1/2 -ml-0.5', left: 'right-full top-1/2 -translate-y-1/2 -mr-0.5',
  above: 'bottom-full left-1/2 -translate-x-1/2 -mb-0.5', below: 'top-full left-1/2 -translate-x-1/2 -mt-0.5',
}

/** Groups are told apart by shape, because red and blue are reserved for map sides. */
export function GroupMark({ group, className }: { group: number; className?: string }) {
  const shapes = [
    <circle key="0" cx="6" cy="6" r="4.6" />, <rect key="1" x="1.6" y="1.6" width="8.8" height="8.8" />, <path key="2" d="M6 .8 11.4 10.6H.6z" />,
    <path key="3" d="M6 .4 11.6 6 6 11.6.4 6z" />, <path key="4" d="M4.2.8h3.6v3.4h3.4v3.6H7.8v3.4H4.2V7.8H.8V4.2h3.4z" />,
  ]
  return <svg viewBox="0 0 12 12" aria-hidden className={clsx('size-3 shrink-0', group % 2 ? 'fill-ink-2' : 'fill-good', className)}>{shapes[group % shapes.length]}</svg>
}

export function StyleMap({ sample, teams }: { sample: boolean; teams: TeamSummary[] }) {
  const clusters = useClusters(sample)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const ready = clusters.data?.available
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [ready])

  if (clusters.isPending) return <Loading />
  if (clusters.isError) return <ErrorState error={clusters.error} retry={() => void clusters.refetch()} />
  const { available, reason, points, features, method } = clusters.data
  if (!available) return <Empty>The map cannot be drawn yet. {reason}</Empty>

  const byId = new Map(teams.map((t) => [t.id, t]))
  const groups = [...new Set(points.map((p) => p.cluster))].sort((a, b) => a - b)
  return (
    <div>
      <div className="flex items-start justify-between gap-3 text-[13px] text-ink-2"><p>Teams close together play alike. Shapes mark the groups found.</p>{sample && <SampleTag />}</div>
      <div ref={box} className="relative mt-3 rounded-md border border-line bg-page" style={{ height: HEIGHT }}>
        {width > 0 && placeTeams(points, width, HEIGHT).map((p) => {
          const team = byId.get(p.team_id)
          return (
            <Link key={p.team_id} to={`/teams/${encodeURIComponent(p.team_id)}`} style={{ left: p.left, top: p.top }}
              aria-label={`${p.team_name}, group ${p.cluster + 1}`}
              className="group absolute flex size-6 -translate-1/2 items-center justify-center rounded-full text-xs hover:z-10 hover:bg-raised focus-visible:z-10">
              <GroupMark group={p.cluster} />
              {p.label && <span className={clsx('absolute whitespace-nowrap text-ink', LABEL[p.label])}>{p.team_name}</span>}
              <span className={clsx('pointer-events-none absolute hidden rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-left whitespace-nowrap group-hover:block group-focus-visible:block',
                p.top > HEIGHT / 2 ? 'bottom-full mb-1' : 'top-full mt-1', p.left > width / 2 ? 'right-0' : 'left-0')}>
                <span className="block font-semibold text-ink">{p.team_name}</span>
                {team && <span className="num block text-ink-2">{formatRecord(team)} in {plural(team.games, 'game')}, {styleLabel(team.archetype)?.toLowerCase() ?? 'not classified'}</span>}
              </span>
            </Link>
          )
        })}
      </div>
      <ul className="mt-3 space-y-1 text-[13px]">
        {groups.map((group) => (
          <li key={group} className="flex items-baseline gap-2">
            <GroupMark group={group} className="translate-y-0.5" />
            <span className="shrink-0 text-ink-2">Group {group + 1}</span>
            <span>{points.filter((p) => p.cluster === group).map((p) => p.team_name).join(', ')}</span>
          </li>
        ))}
      </ul>
      <details className="mt-3 text-[13px] text-ink-2">
        <summary className="cursor-pointer font-medium hover:text-ink">What is compared</summary>
        <p className="mt-1.5">{features.join(', ')}.</p>
        <p className="mt-1.5 text-ink-3">{method}</p>
      </details>
    </div>
  )
}
