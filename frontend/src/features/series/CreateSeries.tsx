import clsx from 'clsx'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { api } from '@/api/client'
import type { RuleSet, SeriesCreate, SeriesState, Side } from '@/api/types'
import { Button, Field, Input, Panel, SampleTag, Select } from '@/components/ui'
import { Segmented } from '@/features/draft/bits'
import { storeSeries, useTeams } from '@/features/draft/hooks'
import { describeRules, RULE_INFO, type RulePreset } from '@/features/draft/logic'

const SIDES = [{ value: 'BLUE' as Side, label: 'Blue' }, { value: 'RED' as Side, label: 'Red' }]
const FREE_TEXT = 'other'
const DEFAULT_RULES: RuleSet = {
  preset: 'FULL_FEARLESS', lock_scope: 'BOTH_TEAMS', bans_carry_over: false, reset_before_games: [], bans_per_team: 5, allow_skipped_bans: true,
}

export function CreateSeries({ opponentId, onCancel }: { opponentId?: string; onCancel?: () => void }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const teams = useTeams()
  const [name, setName] = useState('')
  const [ourName, setOurName] = useState('Our team')
  const [opponent, setOpponent] = useState(opponentId ?? '')
  const [opponentName, setOpponentName] = useState('')
  const [bestOf, setBestOf] = useState(3)
  const [side, setSide] = useState<Side>('BLUE')
  const [firstPick, setFirstPick] = useState<Side>('BLUE')
  const [date, setDate] = useState('')
  const [rules, setRules] = useState(DEFAULT_RULES)
  const [state, setState] = useState<{ pending: boolean; error?: string }>({ pending: false })
  const team = teams.data?.find((t) => t.id === opponent)
  const rival = team?.name ?? opponentName.trim()
  const effective = { ...rules, reset_before_games: rules.reset_before_games?.filter((n) => n <= bestOf) }
  const patch = (p: Partial<RuleSet>) => setRules((r) => ({ ...r, ...p }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (state.pending) return
    setState({ pending: true })
    const body: SeriesCreate = {
      name: name.trim() || (rival ? `vs ${rival}` : 'Untitled series'), our_name: ourName.trim() || 'Our team', best_of: bestOf, rules: effective,
      opponent_team_id: team?.id ?? null, opponent_name: team ? null : opponentName.trim() || null, our_side: side, first_pick: firstPick, scheduled_for: date || null,
    }
    try {
      const series = await api.post<SeriesState>('/series', body)
      storeSeries(client, series)
      void navigate(`/draft/${series.id}/1`)
    } catch (err) {
      setState({ pending: false, error: err instanceof Error ? err.message : 'The series could not be created.' })
    }
  }

  return (
    <Panel title="New series">
      <form onSubmit={(e) => void submit(e)} className="grid gap-x-10 gap-y-6 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Field label="Series name"><Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={rival ? `vs ${rival}` : 'Week 4 playoffs'} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Our team"><Input value={ourName} maxLength={60} onChange={(e) => setOurName(e.target.value)} /></Field>
            <Field label="Date (optional)"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <div className="grid grid-cols-2 items-end gap-3">
            <Field label="Opponent">
              <Select value={team || !teams.data ? opponent : opponent && FREE_TEXT} onChange={(e) => setOpponent(e.target.value)}>
                <option value="">Choose a scouted team</option>
                {teams.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                <option value={FREE_TEXT}>Another team, type the name</option>
              </Select>
            </Field>
            {team ? (team.is_sample && <div className="pb-1.5"><SampleTag /></div>)
              : opponent && teams.data && <Field label="Opponent name"><Input value={opponentName} maxLength={60} onChange={(e) => setOpponentName(e.target.value)} /></Field>}
          </div>
          {teams.isError && <p className="text-xs text-warn">The scouted teams could not be loaded. You can still type a name.</p>}
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <Choice label="Length" className="w-full"><Segmented label="Length" value={bestOf} onChange={setBestOf} options={[1, 3, 5].map((n) => ({ value: n, label: `Best of ${n}` }))} /></Choice>
            <Choice label="Our side, game 1"><Segmented label="Our side, game 1" value={side} onChange={setSide} options={SIDES} /></Choice>
            <Choice label="First pick, game 1"><Segmented label="First pick, game 1" value={firstPick} onChange={setFirstPick} options={SIDES} /></Choice>
          </div>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-[13px] font-medium text-ink-2">Rules</legend>
          {(Object.keys(RULE_INFO) as RulePreset[]).map((p) => (
            <label key={p} className={clsx('flex cursor-pointer gap-2.5 rounded-md border px-3 py-2', rules.preset === p ? 'border-line-strong bg-raised' : 'border-line hover:border-line-strong')}>
              <input type="radio" name="rules" checked={rules.preset === p} onChange={() => patch({ preset: p })} className="mt-1 accent-accent" />
              <span><b className="block text-[13px] font-semibold">{RULE_INFO[p].label}</b><span className="text-xs text-ink-2">{RULE_INFO[p].text}</span></span>
            </label>
          ))}
          {rules.preset === 'CUSTOM' && (
            <div className="mt-1 flex flex-col gap-3 border-l-2 border-line-strong pl-3.5">
              <Field label="Earlier picks">
                <Select value={rules.lock_scope} onChange={(e) => patch({ lock_scope: e.target.value as RuleSet['lock_scope'] })}>
                  <option value="BOTH_TEAMS">Locked for both teams</option>
                  <option value="PICKING_TEAM">Locked for the team that played them</option>
                  <option value="NONE">Open again every game</option>
                </Select>
              </Field>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <Choice label="Bans per team"><Segmented label="Bans per team" value={rules.bans_per_team} onChange={(n) => patch({ bans_per_team: n })} options={[5, 3, 0].map((n) => ({ value: n, label: n || 'None' }))} /></Choice>
                {bestOf > 1 && (
                  <fieldset><legend className="mb-1 text-[13px] font-medium text-ink-2">Reset locks before game</legend>
                    <div className="flex h-7 items-center gap-3">
                      {Array.from({ length: bestOf - 1 }, (_, i) => i + 2).map((n) => (
                        <Check key={n} label={String(n)} checked={!!rules.reset_before_games?.includes(n)}
                          onChange={(on) => patch({ reset_before_games: on ? [...(rules.reset_before_games ?? []), n].sort() : rules.reset_before_games?.filter((x) => x !== n) })} />
                      ))}
                    </div>
                  </fieldset>
                )}
              </div>
              <Check label="Bans carry over to later games" checked={rules.bans_carry_over} onChange={(on) => patch({ bans_carry_over: on })} />
              <Check label="Teams may skip a ban" checked={rules.allow_skipped_bans} onChange={(on) => patch({ allow_skipped_bans: on })} />
              <p className="text-xs text-ink-2">{describeRules(effective)}</p>
            </div>
          )}
        </fieldset>

        <div className="flex items-center gap-2 xl:col-span-2">
          <Button type="submit" variant="primary" disabled={state.pending}>{state.pending ? 'Creating' : 'Create and open draft'}</Button>
          {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
          {state.error && <p role="alert" className="text-[13px] text-warn">{state.error}</p>}
        </div>
      </form>
    </Panel>
  )
}

const Choice = ({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) =>
  <div className={clsx('flex flex-col items-start gap-1', className)}><span aria-hidden className="text-[13px] font-medium text-ink-2">{label}</span>{children}</div>

const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) => (
  <label className="flex cursor-pointer items-center gap-1.5 text-[13px]">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-accent" />{label}
  </label>
)
