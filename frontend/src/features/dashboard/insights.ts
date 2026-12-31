import type { SeriesSummary, Stat, TeamProfile, TeamSummary } from '@/api/types'
import { parseSchedule, parseTimestamp } from '../scouting/format'

/** Planned series that have not begun, soonest first. The rest, most recently changed first. */
export function splitSeries(series: SeriesSummary[], now: Date) {
  const planned = (s: SeriesSummary) => !s.finished && !!s.scheduled_for && parseSchedule(s.scheduled_for) >= now
  const upcoming = series.filter(planned).sort((a, b) => parseSchedule(a.scheduled_for!).getTime() - parseSchedule(b.scheduled_for!).getTime())
  const recent = series.filter((s) => !planned(s) || s.games_started > 0)
    .sort((a, b) => parseTimestamp(b.updated_at).getTime() - parseTimestamp(a.updated_at).getTime())
  return { upcoming, recent }
}

/** The opponent to prepare for: the next planned series, then the latest draft, then a saved team. */
export function focusTeam(upcoming: SeriesSummary[], recent: SeriesSummary[], teams: TeamSummary[]) {
  const next = upcoming.find((s) => s.opponent_team_id)
  if (next) return { id: next.opponent_team_id!, why: 'Next opponent' }
  const last = recent.find((s) => s.opponent_team_id)
  if (last) return { id: last.opponent_team_id!, why: 'Latest opponent' }
  const saved = teams.find((t) => t.saved)
  return saved ? { id: saved.id, why: 'Saved opponent' } : null
}

const FIRSTS = ['first_blood_rate', 'first_tower_rate', 'first_dragon_rate', 'first_herald_rate', 'first_baron_rate']

/** First objectives whose 95% interval excludes 50%, clearest first. Everything else is not settled by the data. */
export function clearFirsts(profile: TeamProfile): Stat[] {
  return profile.stats
    .filter((s) => FIRSTS.includes(s.key) && s.value != null && s.ci_low != null && s.ci_high != null && (s.ci_low > 0.5 || s.ci_high < 0.5))
    .sort((a, b) => Math.abs(b.value! - 0.5) - Math.abs(a.value! - 0.5))
}
