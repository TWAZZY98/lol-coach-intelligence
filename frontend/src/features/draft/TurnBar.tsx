import clsx from 'clsx'
import { Ban, Pause, Play, Redo2, RotateCcw, TimerReset, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useChampions } from '@/api/champions'
import type { GameState, SeriesState } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button } from '@/components/ui'
import { Tip } from './bits'
import { PHASE_LABEL, SIDE_LABEL, teamOn, teamName, timeline, type TimelineCell } from './logic'

const TURN_SECONDS = 30

interface Props {
  series: SeriesState
  game: GameState
  pending: boolean
  onUndo: () => void
  onRedo: () => void
  onReset: () => void
}

export function TurnBar({ series, game, pending, onUndo, onRedo, onReset }: Props) {
  const [running, setRunning] = useState(false)
  const step = game.current_step
  return (
    <section aria-label="Draft order" className="flex h-[78px] shrink-0 items-center gap-4 border-b border-line bg-panel px-3">
      <div aria-live="polite" className={clsx('flex h-14 w-44 shrink-0 flex-col justify-center border-l-4 pl-3 min-[1700px]:w-60',
        !step || !game.editable ? 'border-line-strong' : step.side === 'BLUE' ? 'border-blue-team' : 'border-red-team')}>
        {step && game.editable ? <>
          <b className="flex font-display text-xl leading-tight font-semibold whitespace-pre">
            <span className="truncate">{teamOn(game, step.side).name}</span><span className="shrink-0">{step.type === 'BAN' ? ' to ban' : ' to pick'}</span>
          </b>
          <span className="num text-xs text-ink-2">{PHASE_LABEL[step.phase]}, {step.index + 1} of {game.sequence.length}</span>
        </> : <>
          <b className="font-display text-xl leading-tight font-semibold">{step ? 'Not open yet' : 'Draft complete'}</b>
          <span className="truncate text-xs text-ink-2">{step ? `Game ${game.number}` : game.winner ? `Won by ${teamName(series, game.winner)}` : 'No result yet'}</span>
        </>}
      </div>
      <Timeline game={game} />
      <div className="flex shrink-0 items-center gap-1">
        {step && game.editable && <Timer key={step.index} running={running} setRunning={setRunning} />}
        <Icon label="Undo" hint="Undo (Ctrl Z)" disabled={!game.can_undo || pending} onClick={onUndo}><Undo2 className="size-4" /></Icon>
        <Icon label="Redo" hint="Redo (Ctrl Shift Z)" disabled={!game.can_redo || pending} onClick={onRedo}><Redo2 className="size-4" /></Icon>
        <Icon label="Reset draft" hint="Reset this draft" disabled={!game.can_undo || pending} onClick={onReset}><RotateCcw className="size-4" /></Icon>
      </div>
    </section>
  )
}

function Icon({ label, hint, ...props }: { label: string; hint: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Tip side="bottom" text={hint}><Button variant="ghost" aria-label={label} className="w-8 px-0!" {...props} /></Tip>
}

/** Two lanes, blue above red, read left to right in draft order. */
export function Timeline({ game }: { game: GameState }) {
  const { name } = useChampions()
  const label = ({ step, state, championId, skipped }: TimelineCell) =>
    `${step.index + 1}. ${SIDE_LABEL[step.side]} ${step.type === 'BAN' ? 'ban' : 'pick'}: ${
      championId ? name(championId) : skipped ? 'skipped' : state === 'current' ? 'on turn' : 'to come'}`
  return (
    <div className="flex min-w-0 flex-1 justify-center gap-3 min-[1700px]:gap-5">
      {timeline(game).map(({ phase, cells }) => (
        <div key={phase} className="min-w-0">
          <div className="mb-0.5 truncate text-xs text-ink-3">{phase.startsWith('BAN') ? 'Bans' : 'Picks'}</div>
          <ol aria-label={PHASE_LABEL[phase]} className="grid grid-flow-col grid-rows-2 gap-x-px gap-y-0.5">
            {cells.map((cell) => {
              const blue = cell.step.side === 'BLUE'
              return (
                <li key={cell.step.index} aria-label={label(cell)} aria-current={cell.state === 'current' && game.editable ? 'step' : undefined}
                  title={label(cell)} data-side={cell.step.side}
                  style={{ gridColumn: cell.step.index - cells[0].step.index + 1, gridRow: blue ? 1 : 2 }}
                  className={clsx('relative flex size-6 items-center justify-center rounded-sm text-xs min-[1700px]:w-7',
                    cell.state === 'current' && game.editable ? (blue ? 'bg-blue-team text-page' : 'bg-red-team text-page')
                      : blue ? 'bg-blue-dim text-ink-2' : 'bg-red-dim text-ink-2')}>
                  {cell.championId ? <span aria-hidden className="relative flex">
                    <ChampionPortrait id={cell.championId} size={24} className={cell.step.type === 'BAN' ? BANNED : undefined} />
                    {cell.step.type === 'BAN' && <Slash />}
                  </span>
                    : cell.skipped ? <span aria-hidden>-</span>
                      : cell.step.type === 'BAN' ? <Ban aria-hidden className="size-3" /> : <span aria-hidden className="num">{cell.step.slot + 1}</span>}
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </div>
  )
}

/** The mark of a ban made in this game: grey portrait, one diagonal line. */
export const BANNED = 'opacity-55 grayscale'
export const Slash = () => (
  <svg aria-hidden viewBox="0 0 10 10" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full text-ink-3">
    <line x1="1" y1="9" x2="9" y2="1" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
  </svg>
)

/** A personal reminder. Nothing happens in the draft when it runs out. Remounted on every step. */
function Timer({ running, setRunning }: { running: boolean; setRunning: (on: boolean) => void }) {
  const [left, setLeft] = useState(TURN_SECONDS)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(timer)
  }, [running])
  return (
    <div role="group" aria-label="Turn timer" className="mr-1 flex items-center rounded-md border border-line bg-page">
      <span role="timer" className={clsx('num w-9 text-center font-display text-lg leading-none font-semibold', left <= 10 ? 'text-warn' : running ? 'text-ink' : 'text-ink-3')}>{left}</span>
      <Icon label={running ? 'Pause timer' : 'Start timer'} hint={running ? 'Pause timer' : 'Start a 30 second timer. It only reminds you.'} onClick={() => setRunning(!running)}>
        {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </Icon>
      <Icon label="Reset timer" hint="Back to 30 seconds" onClick={() => setLeft(TURN_SECONDS)}><TimerReset className="size-3.5" /></Icon>
    </div>
  )
}
