import { useId, useState, type FormEvent } from 'react'
import { useChampions } from '@/api/champions'
import type { Schemas } from '@/api/client'
import { ROLE_LABEL, ROLES, type Side } from '@/api/types'
import { Button, Field, Input, Select } from '@/components/ui'
import { buildMatch, COUNTS, emptyForm, FIRSTS, type ManualForm, type SideForm } from './manual'

const SIDES = [['BLUE', 'Blue side'], ['RED', 'Red side']] as const
const LEGEND = 'mb-2 text-[13px] font-semibold'

export function ManualMatchForm({ pending, onSubmit }:
  { pending: boolean; onSubmit: (match: Schemas['MatchRecord'], done: () => void) => void }) {
  const [form, setForm] = useState(emptyForm)
  const [problem, setProblem] = useState<string>()
  const listId = useId()
  const { data } = useChampions()
  const set = (part: Partial<ManualForm>) => setForm((f) => ({ ...f, ...part }))
  const setSide = (side: Side, part: Partial<SideForm>) =>
    setForm((f) => ({ ...f, teams: { ...f.teams, [side]: { ...f.teams[side], ...part } } }))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const built = buildMatch(form, `manual-${form.date || 'undated'}-${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)}`)
    if ('problem' in built) return setProblem(built.problem)
    setProblem(undefined)
    onSubmit(built.match, () => setForm(emptyForm()))
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <datalist id={listId}>{data?.champions.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="Date"><Input type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label="Patch"><Input value={form.patch} placeholder="16.1" onChange={(e) => set({ patch: e.target.value })} /></Field>
        <Field label="Game length"><Input value={form.duration} placeholder="31:44" onChange={(e) => set({ duration: e.target.value })} /></Field>
        <Field label="Winner">
          <Select value={form.winner} onChange={(e) => set({ winner: e.target.value as Side | '' })}>
            <option value="">Choose</option>{SIDES.map(([s, l]) => <option key={s} value={s}>{form.teams[s].name.trim() || l}</option>)}
          </Select>
        </Field>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {SIDES.map(([side, label]) => {
          const team = form.teams[side]
          return (
            <fieldset key={side} className={`min-w-0 border-l-2 pl-3 ${side === 'BLUE' ? 'border-blue-team' : 'border-red-team'}`}>
              <legend className="sr-only">{label}</legend>
              <Field label={`${label} team`}><Input value={team.name} placeholder="Team name" maxLength={80} onChange={(e) => setSide(side, { name: e.target.value })} /></Field>
              <div className="mt-3 grid grid-cols-[52px_1fr_1fr] items-center gap-x-2 gap-y-1.5 text-[13px]">
                <span /><span className="text-xs text-ink-3">Champion</span><span className="text-xs text-ink-3">Player (optional)</span>
                {ROLES.map((role) => (
                  <div key={role} className="contents">
                    <span className="text-ink-2">{ROLE_LABEL[role]}</span>
                    <Input aria-label={`${label} ${ROLE_LABEL[role]} champion`} list={listId} className="w-full min-w-0" value={team.picks[role]} onChange={(e) => setSide(side, { picks: { ...team.picks, [role]: e.target.value } })} />
                    <Input aria-label={`${label} ${ROLE_LABEL[role]} player`} className="w-full min-w-0" value={team.players[role]} onChange={(e) => setSide(side, { players: { ...team.players, [role]: e.target.value } })} />
                  </div>
                ))}
              </div>
              <div className="mt-3"><Field label="Bans" hint="Champion names separated by commas"><Input value={team.bans} placeholder="Azir, Lee Sin" onChange={(e) => setSide(side, { bans: e.target.value })} /></Field></div>
            </fieldset>
          )
        })}
      </div>

      <div className="grid gap-5 border-t border-line pt-4 md:grid-cols-2">
        <fieldset>
          <legend className={LEGEND}>Who took it first</legend>
          <div className="grid grid-cols-2 gap-2.5">
            {FIRSTS.map(([key, label]) => (
              <Field key={key} label={label}>
                <Select value={form.firsts[key]} onChange={(e) => set({ firsts: { ...form.firsts, [key]: e.target.value as Side | '' } })}>
                  <option value="">Unknown</option><option value="BLUE">Blue</option><option value="RED">Red</option>
                </Select>
              </Field>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className={LEGEND}>Totals</legend>
          <div className="grid grid-cols-[1fr_72px_72px] items-center gap-x-2 gap-y-1.5 text-[13px]">
            <span /><span className="text-xs text-ink-3">Blue</span><span className="text-xs text-ink-3">Red</span>
            {COUNTS.map(([key, label]) => (
              <div key={key} className="contents">
                <span className="text-ink-2">{label}</span>
                {SIDES.map(([side, name]) => (
                  <Input key={side} type="number" min={0} aria-label={`${name} ${label}`} className="w-full" value={form.teams[side].counts[key]}
                    onChange={(e) => setSide(side, { counts: { ...form.teams[side].counts, [key]: e.target.value } })} />
                ))}
              </div>
            ))}
            <label htmlFor={`${listId}-gold`} className="text-ink-2">Blue gold lead at 15 (negative if behind)</label>
            <Input id={`${listId}-gold`} type="number" step={1} className="col-span-2" value={form.blueGold} onChange={(e) => set({ blueGold: e.target.value })} />
          </div>
        </fieldset>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Saving match' : 'Save match'}</Button>
        {problem ? <p role="alert" className="text-[13px] text-warn">{problem}</p> : <p className="text-[13px] text-ink-3">Leave a field blank when you do not know it. Blank is not counted as zero.</p>}
      </div>
    </form>
  )
}
