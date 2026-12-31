import clsx from 'clsx'
import { Bot, GitCompareArrows, SkipForward } from 'lucide-react'
import { useChampions } from '@/api/champions'
import { ROLE_LABEL, type Champion, type GameState, type SeriesState, type Side } from '@/api/types'
import { ChampionPortrait } from '@/components/ChampionPortrait'
import { Button, Tag } from '@/components/ui'
import { Tip } from './bits'
import { DAMAGE_LABEL, DIFFICULTY_LABEL, PLAYSTYLE_LABEL, teamOn } from './logic'

const RATINGS = {
  early: 'Early', mid: 'Mid game', late: 'Late', teamfight: 'Teamfight', splitpush: 'Split push', objective: 'Objectives',
  engage: 'Engage', disengage: 'Disengage', cc: 'CC', frontline: 'Frontline', mobility: 'Mobility',
} as const

interface Props {
  series: SeriesState
  game: GameState
  selected: string | null
  compared: boolean
  pending: string | null
  onSelect: (id: string) => void
  onCompare: (id: string) => void
  onCommit: (id: string | null) => void
  onAuto: () => void
}

/** The champion under consideration, and the buttons that move the draft forward. */
export function ChampionDetail({ series, game, selected, compared, pending, onSelect, onCompare, onCommit, onAuto }: Props) {
  const { byId } = useChampions()
  const champion = selected ? byId.get(selected) : undefined
  const step = game.current_step!
  const verb = step.type === 'BAN' ? 'Ban' : 'Lock in'
  const theirTurn = teamOn(game, step.side).team === 'THEM'
  return (
    <section aria-label="Selected champion" className="flex h-[194px] shrink-0 flex-col border-t border-line bg-panel">
      <div className="flex min-h-0 flex-1 px-3 py-2">
        {champion ? <Facts champion={champion} game={game} onSelect={onSelect} /> : (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center text-ink-3">
            <p>Select a champion to see ratings and matchups.</p>
            <p className="text-xs"><Key>/</Key> search <Key>Enter</Key> {verb.toLowerCase()} <Key>Ctrl Z</Key> undo. Double-click to {verb.toLowerCase()} at once.</p>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2.5">
        <Button onClick={onAuto} disabled={!!pending}>
          <Bot className="size-3.5" aria-hidden />{pending === 'auto' ? 'Choosing' : theirTurn ? `Let ${series.opponent_team_id ? 'opponent' : 'them'} act` : 'Play best suggestion'}
        </Button>
        {step.type === 'BAN' && series.rules.allow_skipped_bans && (
          <Button variant="ghost" onClick={() => onCommit(null)} disabled={!!pending}><SkipForward className="size-3.5" aria-hidden />Skip ban</Button>
        )}
        <span className="flex-1" />
        {champion && (
          <Button variant="ghost" aria-pressed={compared} onClick={() => onCompare(champion.id)}>
            <GitCompareArrows className="size-3.5" aria-hidden />{compared ? 'Comparing' : 'Compare'}
          </Button>
        )}
        <Button variant="primary" className="min-w-28 max-w-52" disabled={!champion || !!pending} onClick={() => champion && onCommit(champion.id)}>
          <span className="truncate">{pending === 'act' ? 'Saving' : champion ? `${verb} ${champion.name}` : verb}</span>
        </Button>
      </div>
    </section>
  )
}

const Key = ({ children }: { children: string }) =>
  <kbd className="mx-0.5 rounded-sm border border-line bg-page px-1 font-sans text-ink-2">{children}</kbd>

function Facts({ champion: c, game, onSelect }: { champion: Champion; game: GameState; onSelect: (id: string) => void }) {
  const roles = [c.primary_role, ...c.secondary_roles].filter((r) => r != null).map((r) => ROLE_LABEL[r]).join(', ')
  // A ban is judged as a pick for the other side.
  const step = game.current_step!
  const [picker, enemy]: Side[] = (step.side === 'BLUE') === (step.type === 'PICK') ? ['BLUE', 'RED'] : ['RED', 'BLUE']
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex items-center gap-2.5">
        <ChampionPortrait id={c.id} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <h3 className="font-display text-lg leading-none font-semibold whitespace-nowrap">{c.name}</h3>
            <span className="truncate text-xs text-ink-2">{roles || 'Not rated yet'}</span>
          </div>
          <p className="mt-1 truncate text-xs text-ink-2">
            {[c.damage_type && `${DAMAGE_LABEL[c.damage_type]} damage`, c.difficulty && `${DIFFICULTY_LABEL[c.difficulty]} to play`, ...c.playstyles.map((p) => PLAYSTYLE_LABEL[p])].filter(Boolean).join(', ')}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {c.riot && <Tip text={`${c.riot.title}. Class from Riot Data Dragon ${c.riot.version}.`}><button type="button" className="cursor-help"><Tag>Riot: {c.riot.tags.join(', ')}</Tag></button></Tip>}
          {c.curated && <Tip text="Roles, styles, ratings and matchups are coaching judgement, not measured statistics."><button type="button" className="cursor-help"><Tag>Curated</Tag></button></Tip>}
        </div>
      </div>
      <div className="flex min-h-0 gap-4">
        {c.ratings ? (
          <dl className="grid flex-1 grid-flow-col grid-cols-2 grid-rows-6 gap-x-3">
            {Object.entries(RATINGS).map(([key, label]) => {
              const value = c.ratings![key as keyof typeof RATINGS]
              return (
                <div key={key} className="flex h-[17px] items-center gap-1.5 text-xs">
                  <dt className="flex-1 truncate text-ink-2">{label}</dt>
                  <dd className="num flex items-center gap-1.5">
                    <span aria-hidden className="hidden gap-px min-[1360px]:flex">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={clsx('h-1.5 w-2', n <= value ? 'bg-ink-2' : 'bg-line')} />)}</span>
                    <span className="w-2 text-right">{value}</span>
                  </dd>
                </div>
              )
            })}
          </dl>
        ) : <p className="flex-1 text-xs text-ink-3">Nobody has rated this champion yet, so it is not in the suggestions.</p>}
        <div className="flex w-[44%] flex-col gap-1">
          <Relations label="Works with" items={c.synergies} side={picker} game={game} onSelect={onSelect} />
          <Relations label="Good into" items={c.strong_against} side={enemy} game={game} onSelect={onSelect} />
          <Relations label="Weak into" items={c.counters} side={enemy} game={game} onSelect={onSelect} />
        </div>
      </div>
    </div>
  )
}

function Relations({ label, items, side, game, onSelect }: { label: string; side: Side; items: Champion['synergies']; game: GameState; onSelect: (id: string) => void }) {
  const { name } = useChampions()
  const onBoard = (id: string) => teamOn(game, side).picks.includes(id)
  const gone = (id: string) => !onBoard(id) && game.unavailable.some((u) => u.champion_id === id && u.blocked_sides.includes(side))
  // Champions this side already has matter most right now.
  const sorted = [...items].sort((a, b) => Number(onBoard(b.champion_id)) - Number(onBoard(a.champion_id)) || b.strength - a.strength)
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-xs text-ink-2">{label}</span>
      <div className="flex h-7 min-w-0 flex-wrap gap-1 overflow-hidden p-px">
        {sorted.slice(0, 6).map((r) => (
          <Tip key={r.champion_id} text={<><b className="font-semibold">{name(r.champion_id)}</b>. {r.reason}</>}>
            <button type="button" onClick={() => onSelect(r.champion_id)} aria-label={`${name(r.champion_id)}. ${r.reason}`}
              className={clsx('rounded-sm outline-offset-0', onBoard(r.champion_id) && 'outline-2', side === 'BLUE' ? 'outline-blue-team' : 'outline-red-team')}>
              <ChampionPortrait id={r.champion_id} size={26} dimmed={gone(r.champion_id)} />
            </button>
          </Tip>
        ))}
        {!items.length && <span className="self-center text-xs text-ink-3">None listed</span>}
      </div>
    </div>
  )
}
