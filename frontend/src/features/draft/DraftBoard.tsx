import clsx from 'clsx'
import { Lock } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '@/api/client'
import type { GameState, Role, SeriesState, Side } from '@/api/types'
import { Button, Empty } from '@/components/ui'
import { ConfirmDialog, Segmented, Tip, TipProvider, Toast } from './bits'
import { ChampionDetail } from './ChampionDetail'
import { ChampionGrid } from './ChampionGrid'
import { Composition } from './Composition'
import { DraftComplete, keyOnBlue, SIDE_OPTIONS } from './DraftComplete'
import { useEvaluation, useMediaQuery, useSeriesAction } from './hooks'
import { Log } from './Log'
import { availability, sideOf } from './logic'
import { Pool } from './Pool'
import { MAX_COMPARE, Suggestions } from './Suggestions'
import { TeamColumn } from './TeamColumn'
import { TopBar } from './TopBar'
import { TurnBar } from './TurnBar'

const TABS = { suggestions: 'Suggestions', composition: 'Composition', pool: 'Pool', log: 'Log' } as const
type Tab = keyof typeof TABS

/** One game of a series. Mounted anew per game, so selections never leak from one game to the next. */
export function DraftBoard({ series, game }: { series: SeriesState; game: GameState }) {
  const action = useSeriesAction(series.id)
  const [picked, setPicked] = useState<string | null>(null)
  const [compare, setCompare] = useState<string[]>([])
  const [tab, setTab] = useState<Tab | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const wide = useMediaQuery('(min-width: 1800px)')
  const evaluation = useEvaluation(series, game.number)

  const base = `/series/${series.id}/games/${game.number}`
  const step = game.current_step
  const live = !!step && game.editable
  const isBlocked = (id: string) => availability(game.unavailable.find((u) => u.champion_id === id), step).blocked
  const selected = picked && live && !isBlocked(picked) ? picked : null
  const compared = compare.filter((id) => !isBlocked(id))

  const select = (id: string) => { if (!isBlocked(id)) setPicked(id) }
  const post = (name: string, path: string, body?: object) => action.run(name, () => api.post<SeriesState>(base + path, body))
  async function commit(championId: string | null) {
    if (!live || (championId && isBlocked(championId))) return
    if (await post('act', '/actions', { champion_id: championId, expected_step: game.actions.length })) setPicked(null)
  }
  async function auto() {
    if (await post('auto', '/auto-action', { expected_step: game.actions.length })) setPicked(null)
  }
  const toggleCompare = (id: string) => {
    setCompare(compared.includes(id) ? compared.filter((c) => c !== id) : [...compared, id].slice(0, MAX_COMPARE))
    if (!wide) setTab('suggestions')
  }
  const patchGame = (body: object) => void action.run('setup', () => api.patch(base, body))

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target as HTMLElement
    if (e.defaultPrevented || target.closest('[role=alertdialog]')) return
    const typing = target.matches('input:not([type=checkbox]), textarea, select')
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault()
      if (e.shiftKey ? game.can_redo : game.can_undo) void post(e.shiftKey ? 'redo' : 'undo', e.shiftKey ? '/redo' : '/undo')
    } else if (e.key === '/' && !typing) {
      e.preventDefault()
      search.current?.focus()
      search.current?.select()
    } else if (e.key === 'Escape' && !typing) setPicked(null)
    else if (e.key === 'Enter' && selected && !typing && !target.closest('button, a, input')) void commit(selected)
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  const columnProps = { game, preview: selected, pending: !!action.pending,
    onRoles: (side: Side, roles: Record<Role, string | null> | null) => void action.run('roles', () => api.put(`${base}/roles`, { side, roles })) }
  const suggestions = <Suggestions series={series} game={game} selected={selected} compare={compared} onSelect={select}
    onCommit={(id) => void commit(id)} onCompare={toggleCompare} onClearCompare={() => setCompare([])} />

  return (
    <TipProvider>
      <div className="relative flex h-dvh min-h-[620px] min-w-[1040px] flex-col overflow-hidden">
        <TopBar series={series} game={game} action={action} />
        <TurnBar series={series} game={game} pending={!!action.pending} onUndo={() => void post('undo', '/undo')}
          onRedo={() => void post('redo', '/redo')} onReset={() => setConfirmReset(true)} />
        <div className="flex min-h-0 flex-1">
          <TeamColumn side="BLUE" score={evaluation.data?.blue.total} {...columnProps} />
          <div className="flex min-w-0 flex-1 flex-col">
            {!step ? <DraftComplete series={series} game={game} action={action} evaluation={evaluation.data} />
              : !game.editable ? <NotOpen series={series} game={game} />
                : <>
                  {game.actions.length === 0 && (
                    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-3 py-2 text-[13px] text-ink-2">
                      <span className="flex items-center gap-2">{series.our_name} on
                        <Segmented label="Our side" value={sideOf(game, 'US')} disabled={!!action.pending} options={SIDE_OPTIONS} onChange={(s) => patchGame({ blue_team: keyOnBlue(s) })} />
                      </span>
                      <Tip text="Set separately from the side. Since 2026 a team may choose its side or the draft order, so red can pick first.">
                        <span className="flex items-center gap-2">First pick
                          <Segmented label="First pick" value={game.first_pick} disabled={!!action.pending} options={SIDE_OPTIONS} onChange={(first_pick) => patchGame({ first_pick })} />
                        </span>
                      </Tip>
                    </div>
                  )}
                  <ChampionGrid game={game} selected={selected} onSelect={select} onCommit={(id) => void commit(id)} searchRef={search} />
                  <ChampionDetail series={series} game={game} selected={selected} compared={!!selected && compared.includes(selected)} pending={action.pending}
                    onSelect={select} onCompare={toggleCompare} onCommit={(id) => void commit(id)} onAuto={() => void auto()} />
                </>}
          </div>
          <TeamColumn side="RED" score={evaluation.data?.red.total} {...columnProps} />
          {wide && step && <Side label="Suggestions" className="w-[372px]"><PanelTitle>Suggestions</PanelTitle><div className="min-h-0 flex-1">{suggestions}</div></Side>}
          <Intel tabs={(Object.keys(TABS) as Tab[]).filter((t) => t !== 'suggestions' || (!wide && !!step))}
            tab={tab ?? (wide || !step ? 'composition' : 'suggestions')} setTab={setTab}>
            {(current) => current === 'suggestions' ? suggestions
              : current === 'composition' ? <Composition game={game} evaluation={evaluation} />
                : current === 'pool' ? <Pool series={series} game={game} /> : <Log series={series} game={game} />}
          </Intel>
        </div>
      </div>
      <ConfirmDialog open={confirmReset} title={`Reset game ${game.number}?`} confirm="Reset draft" pending={!!action.pending} onClose={() => setConfirmReset(false)}
        onConfirm={() => void post('reset', '/reset').then(() => setConfirmReset(false))}>
        All bans, picks and the result of this game are cleared. This cannot be undone.
      </ConfirmDialog>
      <Toast message={action.error} onClose={action.clearError} />
    </TipProvider>
  )
}

const Side = ({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) =>
  <aside aria-label={label} className={clsx('flex min-h-0 shrink-0 flex-col border-l border-line bg-panel', className)}>{children}</aside>
const PanelTitle = ({ children }: { children: string }) =>
  <h2 className="flex h-9 shrink-0 items-center border-b border-line px-3 text-[13px] font-semibold">{children}</h2>

function Intel({ tabs, tab, setTab, children }: { tabs: Tab[]; tab: Tab; setTab: (t: Tab) => void; children: (t: Tab) => React.ReactNode }) {
  const current = tabs.includes(tab) ? tab : tabs[0]
  return (
    <Side label="Analysis" className="w-[316px] min-[1400px]:w-[364px] min-[2200px]:w-[440px]">
      <div role="tablist" aria-label="Analysis" className="flex h-9 shrink-0 border-b border-line px-1.5">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" id={`tab-${t}`} aria-selected={t === current} aria-controls="intel-panel" onClick={() => setTab(t)}
            className={clsx('-mb-px border-b-2 px-2.5 text-[13px] font-medium transition-colors focus-visible:-outline-offset-2',
              t === current ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>{TABS[t]}</button>
        ))}
      </div>
      <div role="tabpanel" id="intel-panel" aria-labelledby={`tab-${current}`} className="relative min-h-0 flex-1 overflow-y-auto">{children(current)}</div>
    </Side>
  )
}

function NotOpen({ series, game }: { series: SeriesState; game: GameState }) {
  const navigate = useNavigate()
  const target = series.games.find((g) => g.number < game.number && g.phase !== 'COMPLETE') ?? series.games[series.current_game - 1]
  return (
    <div className="flex flex-1 items-center justify-center">
      <Empty action={<Button onClick={() => void navigate(`/draft/${series.id}/${target.number}`)}>Go to game {target.number}</Button>}>
        <Lock className="mx-auto mb-2 size-5" aria-hidden />{game.locked_reason}
      </Empty>
    </div>
  )
}
