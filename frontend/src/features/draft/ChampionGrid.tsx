import clsx from 'clsx'
import { Lock, Search } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, ROLES, type Champion, type GameState, type Role } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button, Empty, ErrorState, Loading, Select } from '@/components/ui'
import { Segmented, Tip } from './bits'
import { Slash } from './TurnBar'
import {
  availability, DAMAGE_LABEL, DIFFICULTY_LABEL, filterChampions, lockText, NO_FILTERS, PLAYSTYLE_LABEL,
  type Availability, type DamageType, type Filters, type Playstyle,
} from './logic'

interface Props {
  game: GameState
  selected: string | null
  onSelect: (id: string) => void
  /** Lock in at once: double-click, or Enter on the champion already selected. */
  onCommit: (id: string) => void
  searchRef: RefObject<HTMLInputElement | null>
}

export function ChampionGrid({ game, selected, onSelect, onCommit, searchRef }: Props) {
  const { data, isPending, error, refetch } = useChampions()
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [cursor, setCursor] = useState<string | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }))

  const locks = new Map(game.unavailable.map((u) => [u.champion_id, u]))
  const status = (id: string) => availability(locks.get(id), game.current_step)
  const shown = filterChampions(data?.champions ?? [], filters, (id) => status(id).blocked)
  const open = shown.filter((c) => !status(c.id).blocked).length
  const tabStop = shown.some((c) => c.id === cursor) ? cursor : shown[0]?.id
  const filtered = Object.entries(filters).some(([k, v]) => v !== NO_FILTERS[k as keyof Filters])

  function choose(id: string) {
    if (id === selected) {
      set({ query: '' })
      onCommit(id)
    } else onSelect(id)
  }

  function onSearchKey(e: KeyboardEvent) {
    if (e.key === 'Escape') set({ query: '' })
    if (e.key === 'ArrowDown') { e.preventDefault(); grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus() }
    if (e.key !== 'Enter') return
    e.preventDefault()
    const first = shown.find((c) => !status(c.id).blocked)
    if (!filters.query && selected) onCommit(selected)
    else if (filters.query && first) choose(first.id)
  }

  function onGridKey(e: KeyboardEvent) {
    const cells = [...(grid.current?.querySelectorAll<HTMLElement>('[data-champion]') ?? [])]
    const at = cells.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    const columns = Math.max(1, cells.findIndex((c) => c.offsetTop > cells[0].offsetTop))
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key]
    if (move === undefined) return
    e.preventDefault()
    if (at + move < 0 && e.key === 'ArrowUp') searchRef.current?.focus()
    else cells[at + move]?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pt-2.5 pb-2">
        <div className="relative min-w-32 flex-1">
          <Search aria-hidden className="absolute top-2 left-2 size-4 text-ink-3" />
          <input ref={searchRef} aria-label="Search champions" aria-keyshortcuts="/" placeholder="Search ( / )" value={filters.query}
            onChange={(e) => set({ query: e.target.value })} onKeyDown={onSearchKey} 
            className="h-8 w-full rounded-md border border-line bg-page pr-2.5 pl-8 text-[13px] placeholder:text-ink-3 focus:border-line-strong" />
        </div>
        <Segmented<Role | null> label="Role" value={filters.role} onChange={(role) => set({ role })} className="h-8"
          options={[{ value: null, label: 'All' }, ...ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))]} />
        <div className="flex w-full items-center gap-1.5">
          <Select aria-label="Damage type" className="h-7! min-w-0 px-1.5!" value={filters.damage ?? ''} onChange={(e) => set({ damage: (e.target.value || null) as DamageType | null })}>
            <option value="">Damage</option>
            {Object.entries(DAMAGE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <Select aria-label="Playstyle" className="h-7! min-w-0 px-1.5!" value={filters.playstyle ?? ''} onChange={(e) => set({ playstyle: (e.target.value || null) as Playstyle | null })}>
            <option value="">Style</option>
            {Object.entries(PLAYSTYLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <Select aria-label="Difficulty" className="h-7! min-w-0 px-1.5!" value={filters.difficulty ?? ''} onChange={(e) => set({ difficulty: Number(e.target.value) || null })}>
            <option value="">Difficulty</option>
            {Object.entries(DIFFICULTY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs whitespace-nowrap text-ink-2">
            <input type="checkbox" checked={filters.hideUnavailable} onChange={(e) => set({ hideUnavailable: e.target.checked })} className="accent-accent" />
            Hide locked
          </label>
          <span role="status" className="num ml-auto hidden min-[1360px]:block text-xs whitespace-nowrap text-ink-3">{data && `${open} open`}</span>
        </div>
      </div>

      <div ref={grid} role="group" aria-label="Champions" onKeyDown={onGridKey}
        className="relative grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(50px,1fr))] content-start min-[2200px]:grid-cols-[repeat(auto-fill,minmax(68px,1fr))] gap-x-1 gap-y-0.5 overflow-y-auto px-3 pt-1 pb-3">
        {shown.map((c) => (
          <Cell key={c.id} champion={c} status={status(c.id)} selected={c.id === selected} tabStop={c.id === tabStop}
            pickedBy={game.blue.picks.includes(c.id) ? 'BLUE' : 'RED'}
            onFocus={() => setCursor(c.id)} onSelect={() => onSelect(c.id)} onChoose={() => choose(c.id)}
            onCommit={() => { set({ query: '' }); onCommit(c.id) }} />
        ))}
        {(isPending || error || shown.length === 0) && (
          <div className="col-span-full">
            {isPending ? <Loading label="Loading champions" /> : error ? <ErrorState error={error} retry={() => void refetch()} />
              : <Empty action={filtered && <Button onClick={() => setFilters(NO_FILTERS)}>Clear filters</Button>}>No champion matches these filters.</Empty>}
          </div>
        )}
      </div>
    </div>
  )
}

function Cell({ champion, status, selected, tabStop, pickedBy, onFocus, onSelect, onChoose, onCommit }: {
  champion: Champion; status: Availability; selected: boolean; tabStop: boolean; pickedBy: 'BLUE' | 'RED'
  onFocus: () => void; onSelect: () => void; onChoose: () => void; onCommit: () => void
}) {
  const { blocked, fearless, lock } = status
  const reason = lockText(status)
  return (
    <Tip text={reason}>
      <button type="button" data-champion={champion.id} tabIndex={tabStop ? 0 : -1} onFocus={onFocus}
        aria-disabled={blocked || undefined} aria-pressed={selected}
        aria-label={reason ? `${champion.name}${blocked ? ', unavailable' : ''}. ${reason}` : champion.name}
        // detail is 0 for a keyboard click; a second mouse click is left to onDoubleClick.
        // On a locked champion the click only keeps the reason on screen.
        onPointerDown={(e) => { if (blocked) e.preventDefault() }}
        onClick={(e) => { if (blocked) e.preventDefault(); else (e.detail === 0 ? onChoose : onSelect)() }}
        onDoubleClick={() => { if (!blocked) onCommit() }}
        className={clsx('group flex min-w-0 flex-col items-center gap-0.5 rounded-sm p-0.5 focus-visible:outline-offset-0',
          blocked ? 'cursor-not-allowed' : 'hover:bg-raised', selected && 'bg-raised outline-2 outline-accent')}>
        <span aria-hidden className="relative block">
          <ChampionPortrait id={champion.id} size={44} className="min-[2200px]:size-15!" dimmed={blocked} />
          {lock?.reason === 'BANNED' && <Slash />}
          {lock?.reason === 'PICKED' && <i className={clsx('absolute inset-x-0 bottom-0 h-1', pickedBy === 'BLUE' ? 'bg-blue-team' : 'bg-red-team')} />}
          {fearless && (
            <span className={clsx('num absolute right-0 bottom-0 flex items-center gap-0.5 rounded-tl-sm bg-page px-1 text-xs leading-4 font-medium', blocked ? 'text-ink' : 'text-ink-2')}>
              <Lock className="size-2.5" />G{lock!.game_number}
            </span>
          )}
        </span>
        <span aria-hidden className={clsx('w-full truncate text-center font-display text-xs leading-tight', blocked ? 'text-ink-3' : 'text-ink-2 group-hover:text-ink')}>{champion.name}</span>
      </button>
    </Tip>
  )
}
