import clsx from 'clsx'
import { Ban } from 'lucide-react'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, ROLES, type GameState, type Role, type Side } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { BANNED, Slash } from './TurnBar'
import { roleOf, slotsOf, swapRole, teamOn } from './logic'

interface Props {
  side: Side
  game: GameState
  /** Champion being considered for the slot on turn. */
  preview: string | null
  score: number | null | undefined
  pending: boolean
  onRoles: (side: Side, roles: Record<Role, string | null> | null) => void
}

// Portraits grow on large screens; the inline size is only the default.
const TALL = 'min-[1800px]:size-16!'

/** One team's bans and picks. The red column mirrors the blue one, as on a broadcast. */
export function TeamColumn({ side, game, preview, score, pending, onRoles }: Props) {
  const { name } = useChampions()
  const team = teamOn(game, side)
  const blue = side === 'BLUE'
  const bans = slotsOf(game, side, 'BAN')
  const picks = slotsOf(game, side, 'PICK')
  const live = game.editable
  const turnRing = blue ? 'outline-blue-team' : 'outline-red-team'
  return (
    <section aria-label={`${blue ? 'Blue' : 'Red'} side, ${team.name}`}
      className={clsx('relative flex min-h-0 w-44 shrink-0 flex-col gap-2.5 overflow-y-auto border-line px-2.5 py-2.5 min-[1800px]:w-52', blue ? 'border-r' : 'border-l')}>
      <header className={clsx('flex flex-col border-t-2 pt-1.5', blue ? 'border-blue-team' : 'border-red-team items-end text-right')}>
        <h2 className="w-full truncate font-display text-lg leading-tight font-semibold" title={team.name}>{team.name}</h2>
        <p className="text-xs text-ink-2">{blue ? 'Blue' : 'Red'} side{game.first_pick === side && ', first pick'}</p>
        <p className="num text-xs text-ink-3">{score == null ? 'No composition yet' : <>Composition <b className="font-semibold text-ink">{score.toFixed(0)}</b></>}</p>
      </header>

      {bans.length > 0 && (
        <ol aria-label="Bans" className={clsx('flex gap-1', !blue && 'flex-row-reverse')}>
          {bans.map((slot) => {
            const current = slot.state === 'current' && live
            const shown = slot.championId ?? (current ? preview : null)
            return (
              <li key={slot.step.index} aria-current={current ? 'step' : undefined}
                aria-label={slot.championId ? `Banned ${name(slot.championId)}` : slot.skipped ? 'Skipped ban' : current ? 'Ban on turn' : 'Empty ban'}
                className={clsx('relative flex aspect-square min-w-0 flex-1 items-center justify-center overflow-hidden rounded-sm bg-raised text-ink-3',
                  current && `outline-2 -outline-offset-1 ${turnRing}`)}>
                {shown ? <><ChampionPortrait id={shown} size={36} className={clsx('max-w-full', BANNED)} />{slot.championId && <Slash />}</>
                  : slot.skipped ? <span aria-hidden className="text-xs">Skip</span> : <Ban aria-hidden className="size-3 opacity-60" />}
              </li>
            )
          })}
        </ol>
      )}

      <ol aria-label="Picks" className="flex min-h-0 flex-1 flex-col gap-1.5">
        {picks.map((slot) => {
          const current = slot.state === 'current' && live
          const id = slot.championId
          const role = id ? roleOf(team.roles, id) : undefined
          return (
            <li key={slot.step.index} aria-current={current ? 'step' : undefined}
              className={clsx('flex max-h-32 min-h-13 flex-1 items-center gap-2 rounded-md border px-1.5 transition-colors duration-200',
                blue ? 'flex-row' : 'flex-row-reverse text-right',
                current ? `outline-2 -outline-offset-1 ${turnRing} ${blue ? 'bg-blue-dim' : 'bg-red-dim'} border-transparent`
                  : id ? 'border-line bg-panel' : 'border-dashed border-line')}>
              {id ? <>
                <ChampionPortrait id={id} size={48} className={TALL} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] leading-tight font-semibold" title={name(id)}>{name(id)}</div>
                  <select aria-label={`Role of ${name(id)}`} value={role} disabled={pending}
                    onChange={(e) => onRoles(side, swapRole(team.roles, id, e.target.value as Role))}
                    className={clsx('-mx-1 h-6 field-sizing-content rounded-sm bg-transparent text-xs text-ink-2 hover:bg-raised hover:text-ink', !blue && 'text-right')}>
                    {ROLES.map((r) => <option key={r} value={r} className="bg-raised">{ROLE_LABEL[r]}</option>)}
                  </select>
                </div>
              </> : current ? <>
                {preview ? <ChampionPortrait id={preview} size={48} className={`opacity-60 ${TALL}`} />
                  : <span aria-hidden className="num flex size-12 shrink-0 items-center justify-center rounded-sm bg-page font-display text-lg text-ink">{slot.step.slot + 1}</span>}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] leading-tight font-semibold">{preview ? name(preview) : 'On turn'}</div>
                  <div className="text-xs text-ink-2">{preview ? 'Not locked in' : `Pick ${slot.step.slot + 1}`}</div>
                </div>
              </> : <>
                <span aria-hidden className="num flex size-12 shrink-0 items-center justify-center rounded-sm bg-raised font-display text-lg text-ink-3">{slot.step.slot + 1}</span>
                <span className="text-xs text-ink-3">Pick {slot.step.slot + 1}</span>
              </>}
            </li>
          )
        })}
      </ol>
      {team.roles_manual && (
        <button type="button" disabled={pending} onClick={() => onRoles(side, null)}
          className={clsx('text-xs text-ink-2 underline underline-offset-2 hover:text-ink', blue ? 'self-start' : 'self-end')}>
          Roles set by hand. Back to auto
        </button>
      )}
    </section>
  )
}
