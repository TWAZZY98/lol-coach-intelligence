/** Formatting shared by the scouting pages. Pure functions; `null` never becomes a number. */
import type { Stat } from '@/api/types'

export const NO_DATA = 'No data'

/** Exact halves go to the even neighbour, as in the backend's report texts, so both always show the same number. */
function roundHalfEven(value: number) {
  const floor = Math.floor(value)
  if (value - floor !== 0.5) return Math.round(value)
  return floor % 2 === 0 ? floor : floor + 1
}

export const formatRate = (value: number | null | undefined) =>
  value == null ? NO_DATA : `${roundHalfEven(value * 100)}%`

/** Whole number with a plus or minus sign. Zero has no sign. */
export function formatGold(value: number | null | undefined) {
  if (value == null) return NO_DATA
  const rounded = roundHalfEven(value)
  const digits = Math.abs(rounded).toLocaleString('en-US')
  return rounded > 0 ? `+${digits}` : rounded < 0 ? `−${digits}` : '0'
}

export function formatDuration(seconds: number | null | undefined) {
  if (seconds == null) return NO_DATA
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function formatDecimal(value: number | null | undefined, signed = false) {
  if (value == null) return NO_DATA
  const text = Math.abs(value).toFixed(1)
  if (text === '0.0') return '0'
  return (value < 0 ? '−' : signed ? '+' : '') + text
}

export function formatStat(stat: Pick<Stat, 'key' | 'unit' | 'value'>) {
  if (stat.unit === 'rate') return formatRate(stat.value)
  if (stat.unit === 'gold') return formatGold(stat.value)
  if (stat.unit === 'seconds') return formatDuration(stat.value)
  return formatDecimal(stat.value, stat.key.includes('diff'))
}

export const formatInterval = (stat: Pick<Stat, 'ci_low' | 'ci_high'>) =>
  stat.ci_low == null || stat.ci_high == null ? null : `${formatRate(stat.ci_low)} to ${formatRate(stat.ci_high)}`

/** "14 of 16" when some games do not carry the value, otherwise "16". */
export const formatSample = (stat: Pick<Stat, 'n' | 'games'>) =>
  stat.n === stat.games ? String(stat.n) : `${stat.n} of ${stat.games}`

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

export const formatRecord = (team: { games: number; wins: number }) => `${team.wins}-${team.games - team.wins}`

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const DAY_SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const MOMENT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const MOMENT_YEAR = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** A match date. Sources write "2026-01-12" or "2026-01-12 18:30:00"; anything else is shown as it is. */
export function formatMatchDate(text: string | null | undefined, short = false) {
  if (!text) return 'Not dated'
  const found = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
  if (!found) return text
  return (short ? DAY_SHORT : DAY).format(Date.UTC(+found[1]!, +found[2]! - 1, +found[3]!))
}

/** Server timestamps are UTC, with or without a zone suffix. */
export function parseTimestamp(text: string) {
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(text) ? text : `${text}Z`)
}

export function formatTimestamp(text: string) {
  const date = parseTimestamp(text)
  return Number.isNaN(date.getTime()) ? text : MOMENT_YEAR.format(date)
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** A planned series: a bare date, or a local date and time as typed by the coach. */
export function parseSchedule(text: string) {
  return new Date(DATE_ONLY.test(text) ? `${text}T23:59:59` : text)
}

export function formatSchedule(text: string) {
  const date = parseSchedule(text)
  if (Number.isNaN(date.getTime())) return text
  return DATE_ONLY.test(text) ? formatMatchDate(text) : MOMENT.format(date)
}

export const STYLE_LABEL: Record<string, string> = {
  early_aggressive: 'Early aggression',
  objective_focused: 'Objective control',
  scaling: 'Scaling',
  teamfight: 'Team fighting',
  split_push: 'Split push',
  balanced: 'Balanced',
}

export const styleLabel = (key: string | null) => (key ? (STYLE_LABEL[key] ?? key) : null)

export interface Evidence { label: string; value: string | null; n: number | null; signal: number | null }

/** Splits "First blood: 88% (n=16), signal 100/100" into columns. Text in another shape is kept whole. */
export function parseEvidence(text: string): Evidence {
  const scored = /^(.*): (\S+) \(n=(\d+)\), signal (\d+)\/100$/.exec(text)
  if (scored) return { label: scored[1]!, value: scored[2]!.replace(/^-/, '−').replace(/^([+−]\d+)(\d{3})$/, '$1,$2'), n: Number(scored[3]), signal: Number(scored[4]) }
  const missing = /^(.*): no data, left out$/.exec(text)
  if (missing) return { label: missing[1]!, value: null, n: 0, signal: null }
  return { label: text, value: null, n: null, signal: null }
}
