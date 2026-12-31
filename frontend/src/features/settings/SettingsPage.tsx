import { useMutation, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { api } from '@/api/client'
import { useChampions } from '@/api/champions'
import type { ChampionCatalogue } from '@/api/types'
import { Button, ErrorState, Loading, Page, Panel } from '@/components/ui'
import { formatTimestamp, plural } from '../scouting/format'
import { SourceList } from '../scouting/ImportArea'
import { ConfirmButton, FailureNote, TextLink } from '../scouting/parts'
import { loadSample, useDatasets, useDeleteDataset, useImport, usePublicDemo } from '../scouting/queries'

const LINE = 'grid grid-cols-[150px_1fr] gap-4 border-b border-line/60 px-3.5 py-2.5 text-[13px] last:border-0'

function ChampionData() {
  const champions = useChampions()
  const client = useQueryClient()
  const sync = useMutation({
    mutationFn: () => api.post<ChampionCatalogue>('/champions/sync'),
    onSuccess: (catalogue) => client.setQueryData(['champions'], catalogue),
  })
  const data = champions.data
  return (
    <Panel title="Champion data" flush actions={
      <Button disabled={sync.isPending} onClick={() => sync.mutate()}><RefreshCw className={`size-3.5 ${sync.isPending ? 'animate-spin' : ''}`} aria-hidden />{sync.isPending ? 'Syncing' : 'Sync with Data Dragon'}</Button>
    }>
      {champions.isPending ? <Loading /> : !data ? <ErrorState error={champions.error} retry={() => void champions.refetch()} /> : (
        <>
          {(sync.isError || sync.isSuccess) && (
            <div className="border-b border-line px-3.5 py-2.5"><FailureNote error={sync.error} />{sync.isSuccess && <p role="status" className="text-[13px] text-good">Champion data is up to date.</p>}</div>
          )}
          <dl>
            <div className={LINE}><dt className="text-ink-2">Data Dragon version</dt><dd className="num">{data.ddragon_version ?? 'Not synced. The bundled champion list is in use.'}</dd></div>
            <div className={LINE}><dt className="text-ink-2">Last sync</dt><dd className="num">{data.synced_at ? formatTimestamp(data.synced_at) : 'Never'}</dd></div>
            <div className={LINE}><dt className="text-ink-2">Champions</dt><dd className="num">{data.champions.length}</dd></div>
            <div className={LINE}><dt className="text-ink-2">Without ratings</dt><dd>{data.uncurated.length ? <>{data.uncurated.map(champions.name).join(', ')}<span className="block text-xs text-ink-3">These champions can be drafted but do not count towards composition scores.</span></> : 'None. Every champion has curated ratings.'}</dd></div>
          </dl>
        </>
      )}
    </Panel>
  )
}

function SampleData() {
  const datasets = useDatasets()
  const load = useImport<void>(loadSample)
  const remove = useDeleteDataset()
  const demo = usePublicDemo()
  const sample = datasets.data?.find((d) => d.is_sample)
  return (
    <Panel title="Sample data">
      {datasets.isPending ? <Loading /> : datasets.isError ? <ErrorState error={datasets.error} retry={() => void datasets.refetch()} /> : (
        <div className="space-y-3 text-[13px]">
          <p className="text-ink-2">Six invented teams in an invented league. They are never mixed with your own teams.</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="num font-medium">{sample ? `Loaded, ${plural(sample.matches, 'match', 'matches')}` : 'Not loaded'}</p>
            {demo ? null : sample ? <ConfirmButton label="Remove sample data" confirm="Remove" question="Remove the sample teams and their reports?" pending={remove.isPending} onConfirm={() => remove.mutate(sample.id)} />
              : <Button disabled={load.isPending} onClick={() => load.mutate()}>{load.isPending ? 'Loading' : 'Load sample data'}</Button>}
          </div>
          <FailureNote error={load.error ?? remove.error} />
        </div>
      )}
    </Panel>
  )
}

export function SettingsPage() {
  const { data } = useChampions()
  const demo = usePublicDemo()
  return (
    <Page title="Settings" lead="Champion data, match sources and how to read the numbers.">
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <ChampionData />
          <SampleData />
          <Panel title="How scores work">
            <dl className="space-y-3 text-[13px]">
              <div><dt className="font-medium">Composition score</dt><dd className="text-ink-2">Rates how well five champions fit together. It is not a chance to win.</dd></div>
              <div><dt className="font-medium">Playing style</dt><dd className="text-ink-2">Match statistics and champion ratings, weighted against reference ranges set by coaching judgement.</dd></div>
              <div><dt className="font-medium">Match statistics</dt><dd className="text-ink-2">Counted from your imported matches. n is the number of games that carry the value, and the band is the 95% interval. "No data" means the source does not say. It never means zero.</dd></div>
              {data && <div><dt className="font-medium">Curated ratings</dt><dd className="text-ink-2">{data.curated_note}</dd></div>}
            </dl>
          </Panel>
        </div>
        <div className="space-y-4">
          {!demo && <Panel title="Match data sources" flush actions={<TextLink to="/scouting?view=data" className="text-[13px]">Import matches</TextLink>}>
            <SourceList />
            <p className="border-t border-line px-3.5 py-2.5 text-[13px] text-ink-2">Keys are set as environment variables on the server. They are never entered or shown here.</p>
          </Panel>}
          <Panel title="Legal">
            <p className="text-[13px] text-ink-2">LoL Coach Intelligence isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.</p>
          </Panel>
        </div>
      </div>
    </Page>
  )
}
