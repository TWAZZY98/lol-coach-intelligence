import clsx from 'clsx'
import { FileUp, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, type Schemas } from '@/api/client'
import type { ImportResult } from '@/api/types'
import { Button, Empty, ErrorState, Field, Input, Loading, Panel, SampleTag, Select, Tag } from '@/components/ui'
import { formatTimestamp, plural } from './format'
import { ImportResultView } from './ImportResultView'
import { ManualMatchForm } from './ManualMatchForm'
import { ConfirmButton, FailureNote, TD, TH } from './parts'
import { useDatasets, useDeleteDataset, useGridFolder, useImport, usePublicDemo, useSources } from './queries'

const METHODS = [['file', 'File'], ['manual', 'Manual entry'], ['grid', 'GRID'], ['riot', 'Riot ID']] as const
const STATUS = { ready: ['good', 'Ready'], needs_key: ['warn', 'Needs a key'], needs_folder: ['warn', 'Needs the data folder'] } as const
const SOURCE_NAME: Record<string, string> = { json: 'JSON', csv: 'Simple CSV', oracles_elixir: "Oracle's Elixir", manual: 'Manual entry', riot: 'Riot API', grid: 'GRID', sample: 'Sample' }

const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

function FileImport() {
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [over, setOver] = useState(false)
  const upload = useImport<{ file: File; name: string }>((input) => {
    const form = new FormData()
    form.append('file', input.file)
    if (input.name.trim()) form.append('name', input.name.trim())
    return api.post<ImportResult>('/imports/file', form)
  })
  const choose = (next: File | undefined) => { if (next) { setFile(next); upload.reset() } }
  const submit = (event: FormEvent) => { event.preventDefault(); if (file) upload.mutate({ file, name }) }
  return (
    <form onSubmit={submit} className="space-y-3">
      <label onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); choose(e.dataTransfer.files[0]) }}
        className={clsx('flex cursor-pointer flex-col items-center gap-1.5 rounded-md border border-dashed px-4 py-7 text-center focus-within:border-ink hover:border-ink-3', over ? 'border-ink bg-raised' : 'border-line-strong bg-page')}>
        <FileUp className="size-5 text-ink-3" aria-hidden />
        <span className="font-medium">{file ? file.name : 'Choose a file or drop it here'}</span>
        <span className="text-[13px] text-ink-3">{file ? `${size(file.size)}. Click to choose another.` : "JSON, simple CSV, Oracle's Elixir CSV or a GRID .jsonl.zst file, up to 200 MB. The format is detected."}</span>
        <input type="file" accept=".json,.csv,.jsonl,.zst" className="sr-only" aria-label="Match file" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1"><Field label="Name (optional)"><Input value={name} maxLength={160} placeholder={file?.name ?? 'Spring split scrims'} onChange={(e) => setName(e.target.value)} /></Field></div>
        <Button type="submit" variant="primary" disabled={!file || upload.isPending}>{upload.isPending ? 'Importing' : 'Import matches'}</Button>
      </div>
      <FailureNote error={upload.error} />
      {upload.data && <ImportResultView result={upload.data} />}
    </form>
  )
}

/** The server words every failure for whole files. For one match only the reason matters. */
const matchProblem = (message: string) => {
  const reason = message.replace(/^All 1 matches were rejected\. \S+: /, '')
  return `The match was not saved: ${reason}.`.replace(/\.\.$/, '.')
}

function ManualImport() {
  const save = useImport<Schemas['MatchRecord']>((match) => api.post<ImportResult>('/imports/manual', match))
  return (
    <div className="space-y-3">
      <ManualMatchForm pending={save.isPending} onSubmit={(match, done) => save.mutate(match, { onSuccess: done })} />
      <FailureNote error={save.error && new Error(matchProblem(save.error.message))} />
      {save.data && <ImportResultView result={save.data} />}
    </div>
  )
}

function RiotImport({ ready, detail }: { ready: boolean; detail?: string }) {
  const [riotId, setRiotId] = useState('')
  const [region, setRegion] = useState('europe')
  const [count, setCount] = useState('10')
  const load = useImport<Schemas['RiotImportRequest']>((request) => api.post<ImportResult>('/imports/riot', request))
  if (!ready) return <Empty>The Riot API is not set up on this server. {detail}</Empty>
  const [game, tag] = riotId.split('#').map((part) => part.trim())
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (game && tag) load.mutate({ game_name: game, tag_line: tag, region, count: Number(count) })
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-[13px] text-ink-2">Recent matchmaking games of one player. Team-mates change from game to game, so the profile describes the player, not a team.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Riot ID"><Input value={riotId} placeholder="Name#TAG" className="w-56" onChange={(e) => setRiotId(e.target.value)} /></Field>
        <Field label="Region"><Select value={region} onChange={(e) => setRegion(e.target.value)}><option value="americas">Americas</option><option value="asia">Asia</option><option value="europe">Europe</option><option value="sea">South East Asia</option></Select></Field>
        <Field label="Games"><Input type="number" min={1} max={20} value={count} className="w-20" onChange={(e) => setCount(e.target.value)} /></Field>
        <Button type="submit" variant="primary" disabled={!game || !tag || load.isPending}>{load.isPending ? 'Importing' : 'Import games'}</Button>
      </div>
      <FailureNote error={load.error} />
      {load.data && <ImportResultView result={load.data} />}
    </form>
  )
}

const ALL = '*'
const CLONE = `git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter
git sparse-checkout set lol meta`

function GridImport() {
  const folder = useGridFolder()
  const [event, setEvent] = useState('')
  const [step, setStep] = useState('')
  // One request per event, so a long import shows where it is and keeps what is finished.
  const load = useImport<string[]>(async (events) => {
    const total: ImportResult = { dataset_id: '', dataset_name: '', source: 'grid', is_sample: false, imported: 0, duplicates: 0, rejected: 0, issues: [] }
    for (const [i, name] of events.entries()) {
      setStep(events.length > 1 ? `Importing ${i + 1} of ${events.length}: ${name}` : `Importing ${name}`)
      const one = await api.post<ImportResult>('/imports/grid', { event: name })
      total.dataset_name = events.length > 1 ? `${events.length} GRID datasets` : one.dataset_name
      total.imported += one.imported
      total.duplicates += one.duplicates
      total.rejected += one.rejected
      total.issues.push(...one.issues)
    }
    return total
  })
  if (folder.isPending) return <Loading />
  if (folder.isError) return <ErrorState error={folder.error} retry={() => void folder.refetch()} />
  if (!folder.data.found) return (
    <div className="space-y-3 text-[13px] text-ink-2">
      <p>Cloud9 publishes official GRID match files for the hackathon. No key is needed. In a terminal, go to the folder that contains this project, so the data lands next to it and not inside it, and run:</p>
      <pre className="overflow-x-auto rounded-md border border-line bg-page p-3 text-xs text-ink">{CLONE}</pre>
      <p>The League of Legends part is about 360 MB. The data is licensed for the hackathon only and must not be shared or committed.</p>
      <Button onClick={() => void folder.refetch()} disabled={folder.isFetching}>Look for the folder again</Button>
    </div>
  )
  const names = folder.data.events.map((e) => e.name)
  const submit = (e: FormEvent) => { e.preventDefault(); if (event) load.mutate(event === ALL ? names : [event]) }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-[13px] text-ink-2">Official matches from the hackathon data folder. GRID does not record positions, so roles are worked out from the champions.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Event"><Select value={event} disabled={load.isPending} onChange={(e) => { setEvent(e.target.value); load.reset() }}>
          <option value="">Choose an event</option>
          <option value={ALL}>All {names.length} events (takes a few minutes)</option>
          {folder.data.events.map((e) => <option key={e.name} value={e.name}>{e.name} ({e.series} series)</option>)}
        </Select></Field>
        <Button type="submit" variant="primary" disabled={!event || load.isPending}>{load.isPending ? 'Importing' : 'Import matches'}</Button>
      </div>
      {load.isPending && <p role="status" className="text-[13px] text-ink-2">{step}. Keep this page open.</p>}
      <FailureNote error={load.error} />
      {load.data && <ImportResultView result={load.data} hint="These games are left out because the data itself is incomplete or marked invalid." />}
      <p className="text-xs text-ink-3">Licensed for the hackathon only. Do not show this data on a public website.</p>
    </form>
  )
}

export function SourceList() {
  const sources = useSources()
  if (sources.isPending) return <Loading />
  if (sources.isError) return <ErrorState error={sources.error} retry={() => void sources.refetch()} />
  return (
    <ul>
      {sources.data.map((source) => {
        const [tone, label] = STATUS[source.status as keyof typeof STATUS] ?? ['neutral', source.status]
        return (
          <li key={source.key} className="flex items-start justify-between gap-3 border-b border-line/60 px-3.5 py-2.5 last:border-0">
            <div className="min-w-0"><p className="text-[13px] font-medium">{source.name}</p><p className="text-[13px] text-ink-2">{source.detail}</p></div>
            <Tag tone={tone}>{label}</Tag>
          </li>
        )
      })}
    </ul>
  )
}

export function DatasetTable() {
  const datasets = useDatasets()
  const remove = useDeleteDataset()
  const demo = usePublicDemo()
  if (datasets.isPending) return <Loading />
  if (datasets.isError) return <ErrorState error={datasets.error} retry={() => void datasets.refetch()} />
  if (!datasets.data.length) return <Empty>No match data yet. Import a file or enter a match.</Empty>
  return (
    <>
      {remove.isError && <div className="px-3.5 pt-3"><FailureNote error={remove.error} /></div>}
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <caption className="sr-only">Imported datasets</caption>
          <thead><tr className="border-b border-line">
            <th scope="col" className={TH}>Dataset</th><th scope="col" className={TH}>Source</th><th scope="col" className={`${TH} text-right`}>Matches</th><th scope="col" className={TH}>Imported</th><th scope="col" className={TH}><span className="sr-only">Actions</span></th>
          </tr></thead>
          <tbody>
            {datasets.data.map((d) => (
              <tr key={d.id} className="border-b border-line/60 last:border-0">
                <td className={TD}><span className="flex items-center gap-2"><span className="font-medium break-words">{d.name}</span>{d.is_sample && <SampleTag />}</span>{d.note && <span className="block max-w-[64ch] text-xs text-ink-3">{d.note}</span>}</td>
                <td className={`${TD} whitespace-nowrap text-ink-2`}>{SOURCE_NAME[d.source] ?? d.source}</td>
                <td className={`${TD} num text-right`}>{d.matches}</td>
                <td className={`${TD} num whitespace-nowrap text-ink-2`}>{formatTimestamp(d.imported_at)}</td>
                <td className={`${TD} text-right`}>
                  {!demo && <ConfirmButton label={<><Trash2 className="size-3.5" aria-hidden />Delete</>} pending={remove.isPending}
                    question={`Delete ${plural(d.matches, 'match', 'matches')}?`} onConfirm={() => remove.mutate(d.id)} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!demo && <p className="border-t border-line px-3.5 py-2 text-xs text-ink-3">Deleting a dataset also deletes teams that have no other matches, and their reports.</p>}
    </>
  )
}

export function ImportArea() {
  const [method, setMethod] = useState<(typeof METHODS)[number][0]>('file')
  const sources = useSources()
  const demo = usePublicDemo()
  const riot = sources.data?.find((s) => s.key === 'riot')
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-8">
        {demo ? <Panel title="Add matches"><p className="text-[13px] text-ink-2">This public demo shows invented sample teams only, so imports are switched off. Run the app on your own computer to import JSON, CSV, Oracle's Elixir or GRID files.</p></Panel> : <Panel title="Add matches" actions={
          <div role="group" aria-label="Import method" className="flex gap-1">
            {METHODS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={method === key} onClick={() => setMethod(key)}
                className={clsx('h-7 rounded-md px-2.5 text-[13px] font-medium', method === key ? 'bg-raised text-ink' : 'text-ink-2 hover:text-ink')}>{label}</button>
            ))}
          </div>
        }>
          {method === 'file' && <FileImport />}
          {method === 'manual' && <ManualImport />}
          {method === 'grid' && <GridImport />}
          {method === 'riot' && (sources.isPending ? <Loading /> : <RiotImport ready={riot?.status === 'ready'} detail={riot?.detail} />)}
        </Panel>}
        <Panel title="Datasets" flush><DatasetTable /></Panel>
      </div>
      {!demo && <Panel title="Data sources" flush className="lg:col-span-4"><SourceList /></Panel>}
    </div>
  )
}
