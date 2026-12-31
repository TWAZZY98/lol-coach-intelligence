import { ArrowLeft, Printer, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, type ScoutingReport } from '@/api/types'
import { Button, ErrorState, Loading, Page, SampleTag } from '@/components/ui'
import { formatTimestamp, plural } from '../scouting/format'
import { Champion, ConfirmButton, FailureNote, LinkButton, Notices } from '../scouting/parts'
import { useDeleteReport, useReport } from '../scouting/queries'
import { KIND, KindMark, StatementRow } from './StatementRow'

/** Paper: dark ink on white, and no navigation. The tokens change, so every component follows. */
const PRINT = `@media print {
  @page { margin: 14mm; }
  :root { color-scheme: light; --color-page:#fff; --color-panel:#fff; --color-raised:#eef0f4; --color-line:#c9ced8; --color-line-strong:#8d95a5;
    --color-ink:#14171d; --color-ink-2:#3c4454; --color-ink-3:#5a6273; --color-good:#1c7a4c; --color-good-dim:#e3f3ea; --color-warn:#8a5a00; --color-warn-dim:#fbf0d9; }
  html, body { background: #fff; }
  nav[aria-label="Main"] { display: none; }
}`

export function ReportDocument({ report }: { report: ScoutingReport }) {
  const { name } = useChampions()
  return (
    <article className="mx-auto max-w-[880px] rounded-lg border border-line bg-panel px-10 py-8 print:max-w-none print:border-0 print:p-0">
      <header className="border-b border-line-strong pb-4">
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">Scouting report {report.is_sample && <SampleTag />}</p>
        <h1 className="mt-1 text-[22px] leading-snug font-semibold text-balance">{report.headline}</h1>
        <p className="num mt-1.5 text-[13px] text-ink-2">{plural(report.games_analysed, 'game')} analysed. Created {formatTimestamp(report.created_at)}.</p>
      </header>
      {report.warnings.length > 0 && <div className="border-b border-line py-3"><Notices items={report.warnings} /></div>}

      {report.ban_targets.length > 0 && (
        <section aria-labelledby="ban-targets" className="break-inside-avoid pt-5">
          <h2 id="ban-targets" className="text-base font-semibold">Ban targets</h2>
          <ol className="mt-2 border-t border-line">
            {report.ban_targets.map((t, i) => (
              <li key={t.champion_id} className="grid grid-cols-[20px_170px_1fr_44px] items-center gap-x-3 border-b border-line/60 py-2">
                <span className="num text-ink-3">{i + 1}</span>
                <Champion id={t.champion_id} size={32} strong note={t.role ? ROLE_LABEL[t.role] : 'Role not recorded'} />
                <span className="text-[13px] text-ink-2">{t.reason}</span>
                <span className="num text-right font-medium">{Math.round(t.score)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-1.5 text-xs text-ink-3">Priority score out of 100: 60% pick rate, 40% adjusted win rate.</p>
        </section>
      )}

      <section aria-label="Briefing" className="pt-5">
        {report.narrative ? (
          <>
            <h2 className="text-base font-semibold">Briefing</h2>
            <p className="mt-0.5 text-xs text-ink-3">AI wording of the findings listed below. The findings are the source.</p>
            <div className="mt-2 max-w-[72ch] space-y-2.5 border-l-2 border-line-strong pl-4 leading-relaxed">
              {report.narrative.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
            </div>
          </>
        ) : <p className="text-[13px] text-ink-3">{report.narrative_source}</p>}
      </section>

      <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1 border-y border-line py-2 text-xs text-ink-2">
        {Object.entries(KIND).map(([kind, k]) => <span key={kind} className="flex items-center gap-1.5"><KindMark kind={kind} />{k.label}: {k.meaning}</span>)}
        <span className="ml-auto">n: games behind it</span>
      </p>
      {report.sections.map((section) => (
        <section key={section.key} aria-labelledby={`s-${section.key}`} className="pt-5">
          <h2 id={`s-${section.key}`} className="break-after-avoid text-base font-semibold">{section.title}</h2>
          <ul className="mt-1">
            {section.statements.map((s, i) => <StatementRow key={i} statement={s} championName={name} />)}
          </ul>
        </section>
      ))}
    </article>
  )
}

export function ReportPage() {
  const { reportId = '' } = useParams()
  const navigate = useNavigate()
  const report = useReport(reportId)
  const remove = useDeleteReport(() => void navigate('/reports'))

  if (report.isPending) return <Page title="Scouting report"><Loading /></Page>
  if (report.isError) return <Page title="Scouting report" actions={<LinkButton to="/reports">All reports</LinkButton>}><ErrorState error={report.error} retry={() => void report.refetch()} /></Page>
  const id = encodeURIComponent(report.data.team_id)
  return (
    <div className="px-6 py-5 print:p-0">
      <style>{PRINT}</style>
      <div className="mx-auto mb-4 flex max-w-[880px] flex-wrap items-center gap-2 print:hidden">
        <Link to="/reports" className="mr-auto inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"><ArrowLeft className="size-4" aria-hidden />All reports</Link>
        <ConfirmButton label={<><Trash2 className="size-3.5" aria-hidden />Delete</>} question="Delete this report?" pending={remove.isPending} onConfirm={() => remove.mutate(reportId)} />
        <LinkButton to={`/scouting?team=${id}`}>Macro profile</LinkButton>
        <Button onClick={() => window.print()}><Printer className="size-4" aria-hidden />Print</Button>
        <LinkButton to={`/series?opponent=${id}`} variant="primary">Draft against this team</LinkButton>
        <FailureNote error={remove.error} />
      </div>
      <ReportDocument report={report.data} />
    </div>
  )
}
