import { CheckCircle2, Info } from 'lucide-react'
import type { ImportResult } from '@/api/types'
import { plural } from './format'
import { TextLink } from './parts'

/** What an import did: counts first, then every rejected match with its reason. */
export function ImportResultView({ result, hint = 'Correct these in the file and upload it again. Matches already stored are skipped.' }: { result: ImportResult; hint?: string }) {
  const Icon = result.imported ? CheckCircle2 : Info
  return (
    <div role="status" className="rounded-md border border-line bg-page p-3.5">
      <p className="flex items-center gap-2 font-medium">
        <Icon className={`size-4 ${result.imported ? 'text-good' : 'text-ink-3'}`} aria-hidden />
        {result.imported ? `${plural(result.imported, 'match', 'matches')} imported into ${result.dataset_name}` : `Nothing new. ${result.dataset_name} already holds these matches.`}
      </p>
      <p className="num mt-1 text-[13px] text-ink-2">
        {plural(result.duplicates, 'duplicate')} skipped, {plural(result.rejected, 'match', 'matches')} rejected.
        {result.imported > 0 && <> <TextLink to="/teams">See the teams</TextLink></>}
      </p>
      {result.issues.length > 0 && (
        <div className="mt-3">
          <p className="text-[13px] text-ink-2">{hint}</p>
          <div className="mt-2 max-h-72 overflow-y-auto rounded-sm border border-line">
            <table className="w-full text-[13px]">
              <caption className="sr-only">Rejected matches</caption>
              <thead className="sticky top-0 bg-raised text-xs text-ink-2"><tr><th scope="col" className="w-2/5 px-3 py-1.5 text-left font-medium">Where</th><th scope="col" className="px-3 py-1.5 text-left font-medium">Problem</th></tr></thead>
              <tbody>
                {result.issues.map((issue, i) => (
                  <tr key={i} className="border-t border-line align-top"><td className="num px-3 py-1.5 break-words text-ink-2">{issue.ref}</td><td className="px-3 py-1.5">{issue.message}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.rejected > result.issues.length && <p className="mt-1.5 text-xs text-ink-3">The first {result.issues.length} of {result.rejected} are listed.</p>}
        </div>
      )}
    </div>
  )
}
