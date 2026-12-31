import clsx from 'clsx'
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import type { SeriesSummary } from '@/api/types'
import { Button, Empty, ErrorState, Input, Loading, Page, Panel } from '@/components/ui'
import { TipProvider } from '@/features/draft/bits'
import { useSeriesList } from '@/features/draft/hooks'
import { formatDate } from '@/features/draft/logic'
import { CreateSeries } from './CreateSeries'
import { SeriesOverview } from './SeriesOverview'

export const searchSeries = (list: SeriesSummary[], query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((s) => words.every((w) => `${s.name} ${s.opponent_name} ${s.our_name}`.toLowerCase().includes(w)))
}

export function SeriesPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const list = useSeriesList()
  const opponent = params.get('opponent') ?? undefined
  const creating = params.has('new') || !!opponent || list.data?.length === 0
  const chosen = params.get('id') ?? list.data?.[0]?.id
  const shown = searchSeries(list.data ?? [], query)

  return (
    <TipProvider>
      <Page title="Series Planner" lead="Plan a match, set the rules and keep every game's draft in one place."
        actions={!creating && <Button variant="primary" onClick={() => setParams({ new: '1' })}><Plus className="size-4" aria-hidden />New series</Button>}>
        <div className="grid items-start gap-4 lg:grid-cols-[264px_minmax(0,1fr)]">
          <Panel title="Series" flush>
            <div className="relative border-b border-line p-2.5">
              <Search aria-hidden className="absolute top-4.5 left-4.5 size-4 text-ink-3" />
              <Input aria-label="Search series" placeholder="Name or opponent" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full pl-8!" />
            </div>
            {list.isPending ? <Loading /> : list.error ? <ErrorState error={list.error} retry={() => void list.refetch()} />
              : !shown.length ? <Empty>{query ? 'No series matches this search.' : 'No series yet.'}</Empty> : (
                <ul className="max-h-[calc(100dvh-230px)] divide-y divide-line overflow-y-auto">
                  {shown.map((s) => {
                    const active = !creating && s.id === chosen
                    return (
                      <li key={s.id}>
                        <button type="button" aria-current={active || undefined} onClick={() => setParams({ id: s.id })} onDoubleClick={() => void navigate(`/draft/${s.id}`)}
                          className={clsx('flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-raised focus-visible:-outline-offset-2', active && 'bg-raised')}>
                          <span className="min-w-0 flex-1">
                            <b className="block truncate text-[13px] font-semibold">{s.name}</b>
                            <span className="block truncate text-xs text-ink-2">vs {s.opponent_name}</span>
                            <span className="num block truncate text-xs text-ink-3">{s.scheduled_for ? formatDate(s.scheduled_for) : `Edited ${formatDate(s.updated_at)}`}</span>
                          </span>
                          <span className="num text-right"><b className="font-display text-lg leading-tight font-semibold">{s.score.US} : {s.score.THEM}</b>
                            <span className="block text-xs text-ink-3">{s.finished ? 'Finished' : `Best of ${s.best_of}`}</span></span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
          </Panel>
          {creating ? <CreateSeries opponentId={opponent} onCancel={list.data?.length ? () => setParams({}) : undefined} />
            : chosen && <SeriesOverview key={chosen} id={chosen} onDeleted={() => setParams({})} />}
        </div>
      </Page>
    </TipProvider>
  )
}
