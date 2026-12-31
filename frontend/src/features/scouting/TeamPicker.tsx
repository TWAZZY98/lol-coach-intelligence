import clsx from 'clsx'
import { ChevronDown, X } from 'lucide-react'
import { useId, useState } from 'react'
import type { TeamSummary } from '@/api/types'
import { SampleTag } from '@/components/ui'
import { plural } from './format'
import { useDebounced, useTeams } from './queries'

const SHOWN = 40

/** A searchable team select (ARIA combobox). The search runs on the server after a short pause in typing. */
export function TeamPicker({ label, value, onChange, exclude, placeholder = 'Search teams', clearable, className }: {
  label: string
  value: { id: string; name: string } | null
  onChange: (team: TeamSummary | null) => void
  exclude?: string | null
  placeholder?: string
  clearable?: boolean
  className?: string
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const search = useDebounced(text.trim())
  const teams = useTeams(search, open)
  const options = (teams.data ?? []).filter((t) => t.id !== exclude).slice(0, SHOWN)
  const current = Math.min(active, options.length - 1)

  const close = () => { setOpen(false); setText(''); setActive(0) }
  const choose = (team: TeamSummary) => { onChange(team); close() }

  return (
    <div className={clsx('relative', className)}>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium text-ink-2">{label}</label>
      <div className="relative">
        <input id={id} role="combobox" autoComplete="off" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={open && options[current] ? `${id}-${options[current].id}` : undefined}
          placeholder={value?.name ?? placeholder} value={open ? text : (value?.name ?? '')}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={close}
          onChange={(e) => { setText(e.target.value); setActive(0); setOpen(true) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!open) setOpen(true)
              else if (options.length) setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
            } else if (e.key === 'Enter' && open && options[current]) {
              e.preventDefault()
              choose(options[current])
            } else if (e.key === 'Escape') close()
          }}
          className="h-9 w-full rounded-md border border-line bg-panel pr-9 pl-3 text-sm text-ink placeholder:text-ink-3 hover:border-line-strong" />
        {clearable && value
          ? <button type="button" aria-label={`Remove ${value.name}`} onClick={() => onChange(null)} className="absolute top-1 right-1 flex size-7 items-center justify-center rounded text-ink-3 hover:text-ink"><X className="size-4" aria-hidden /></button>
          : <ChevronDown className="pointer-events-none absolute top-2.5 right-2.5 size-4 text-ink-3" aria-hidden />}
      </div>
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={label}
          className="absolute z-30 mt-1 max-h-80 w-full min-w-72 overflow-y-auto rounded-md border border-line-strong bg-raised py-1 shadow-lg shadow-black/40">
          {options.map((team, i) => (
            <li key={team.id} id={`${id}-${team.id}`} role="option" aria-selected={i === current}
              onMouseDown={(e) => { e.preventDefault(); choose(team) }} onMouseEnter={() => setActive(i)}
              className={clsx('flex cursor-pointer items-center gap-2 px-3 py-1.5', i === current && 'bg-line')}>
              <span className="min-w-0 truncate">{team.name}</span>
              {team.is_sample && <SampleTag />}
              <span className="num ml-auto text-xs whitespace-nowrap text-ink-2">{plural(team.games, 'game')}</span>
            </li>
          ))}
          {!options.length && (
            <li role="presentation" className="px-3 py-2 text-[13px] text-ink-2">
              {teams.isPending ? 'Loading teams' : teams.isError ? teams.error.message : search ? `No team matches "${search}".` : 'No teams yet. Import matches first.'}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
