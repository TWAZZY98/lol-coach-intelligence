import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import type { ScoutingReport } from '@/api/types'
import { ReportDocument } from './ReportPage'

const report: ScoutingReport = {
  id: 'r', team_id: 't', team_name: 'Alpha', is_sample: false, games_analysed: 9, created_at: '2026-01-12T10:00:00+00:00',
  headline: 'Alpha: 5-4 in 9 analysed games', ban_targets: [], narrative: null, narrative_source: 'Rule-based text only: no LLM key is configured.', warnings: [],
  sections: [{ key: 'key_findings', title: 'Key findings', statements: [
    { kind: 'observation', text: 'First dragon: 41% (n=9, 95% interval 22% to 64%).', evidence: ['first_dragon_rate'], n: 9 },
    { kind: 'hypothesis', text: 'They may give up dragons.', evidence: ['dragon_control'], n: 9 },
    { kind: 'recommendation', text: 'Contest early dragons.', evidence: ['dragon_control'], n: null },
  ] }],
}
const show = (r: ScoutingReport) => {
  const client = new QueryClient()
  client.setQueryData(['champions'], { champions: [] })
  return render(<QueryClientProvider client={client}><ReportDocument report={r} /></QueryClientProvider>)
}

test('every statement names its kind, sample size and evidence', () => {
  show(report)
  const [fact, guess, advice] = within(screen.getByRole('region', { name: 'Key findings' })).getAllByRole('listitem')
  expect(fact).toHaveTextContent('ObservationFirst dragon: 41% (95% interval 22% to 64%).n=9')
  expect(guess).toHaveTextContent('Hypothesis')
  expect(guess).toHaveTextContent('Based on: Dragon control')
  expect(advice).toHaveTextContent('Recommendation')
  expect(advice).not.toHaveTextContent('n=')
})

test('a narrative is marked as AI wording, its absence is noted', () => {
  const { unmount } = show(report)
  expect(screen.getByText(/no LLM key is configured/)).toBeInTheDocument()
  unmount()
  show({ ...report, narrative: 'First part.\n\nSecond part.' })
  expect(screen.getByText(/AI wording of the findings/)).toBeInTheDocument()
  expect(screen.getByText('Second part.')).toBeInTheDocument()
})
