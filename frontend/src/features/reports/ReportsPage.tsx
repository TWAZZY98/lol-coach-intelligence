import { Trash2 } from 'lucide-react'
import { Empty, ErrorState, Loading, Page, Panel, SampleTag } from '@/components/ui'
import { formatTimestamp } from '../scouting/format'
import { ConfirmButton, FailureNote, LinkButton, TD, TextLink, TH } from '../scouting/parts'
import { SAMPLE_OPPONENT, useCreateReport, useDeleteReport, useReports } from '../scouting/queries'
import { TeamPicker } from '../scouting/TeamPicker'

export function ReportsPage() {
  const reports = useReports()
  const remove = useDeleteReport()
  const create = useCreateReport()
  return (
    <Page title="Scouting Reports" lead="Printable briefings. Each one keeps the numbers from the day it was made."
      actions={<TeamPicker label="New report on" className="w-72" value={null} placeholder={create.isPending ? 'Creating report' : 'Choose a team'} onChange={(t) => t && create.mutate(t.id)} />}>
      <div className="mb-3 empty:hidden"><FailureNote error={create.error ?? remove.error} /></div>
      <Panel flush>
        {reports.isPending ? <Loading /> : reports.isError ? <ErrorState error={reports.error} retry={() => void reports.refetch()} /> : !reports.data.length ? (
          <Empty action={<LinkButton to={`/scouting?team=${SAMPLE_OPPONENT}`}>Open the sample opponent</LinkButton>}>No reports yet. Choose a team above, or create one from a team's profile.</Empty>
        ) : (
          <table className="w-full text-[13px]">
            <caption className="sr-only">Scouting reports</caption>
            <thead><tr className="border-b border-line"><th scope="col" className={TH}>Team</th><th scope="col" className={TH}>Finding</th><th scope="col" className={`${TH} text-right`}>Games</th><th scope="col" className={TH}>Created</th><th scope="col" className={TH}><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {reports.data.map((r) => (
                <tr key={r.id} className="border-b border-line/60 last:border-0 hover:bg-raised/50">
                  <th scope="row" className={`${TD} text-left font-normal whitespace-nowrap`}><span className="flex items-center gap-2"><TextLink to={`/reports/${r.id}`}>{r.team_name}</TextLink>{r.is_sample && <SampleTag />}</span></th>
                  <td className={`${TD} text-ink-2`}>{r.headline.replace(`${r.team_name}: `, '')}</td>
                  <td className={`${TD} num text-right`}>{r.games_analysed}</td>
                  <td className={`${TD} num whitespace-nowrap text-ink-2`}>{formatTimestamp(r.created_at)}</td>
                  <td className={`${TD} text-right`}><ConfirmButton label={<><Trash2 className="size-3.5" aria-hidden />Delete</>} question="Delete this report?" pending={remove.isPending} onConfirm={() => remove.mutate(r.id)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </Page>
  )
}
