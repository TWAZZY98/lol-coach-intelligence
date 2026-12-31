"""What a team picks and bans. Pure functions over rows."""

from collections import Counter
from collections.abc import Sequence
from itertools import combinations

from app.common import ROLES
from app.macro.rows import GameRow
from app.macro.schemas import BanUsage, ChampionUsage, CompPattern
from app.macro.stats import rate

SMALL_SAMPLE_GAMES = 5
MAX_PAIRS = 10


def champion_usage(rows: Sequence[GameRow]) -> list[ChampionUsage]:
    """One entry per champion the team picked, most picked first."""
    games = len(rows)
    picks = [(pick, row) for row in rows for pick in row.own.picks]
    bans_against = Counter(ban for row in rows for ban in set(row.opponent.bans))
    usage = []
    for champion_id, count in Counter(pick.champion_id for pick, _ in picks).items():
        own = [(pick, row) for pick, row in picks if pick.champion_id == champion_id]
        roles = Counter(pick.role for pick, _ in own if pick.role)
        players = Counter(pick.player for pick, _ in own if pick.player)
        wins = sum(row.own.win for _, row in own)
        usage.append(
            ChampionUsage(
                champion_id=champion_id,
                picks=count,
                wins=wins,
                pick_rate=rate("pick_rate", "Pick rate", [True] * count + [False] * (games - count), games),
                win_rate=rate("win_rate", "Win rate", [row.own.win for _, row in own], games),
                roles={role: roles[role] for role in ROLES if roles[role]},
                players=[player for player, _ in players.most_common()],
                bans_against=bans_against[champion_id],
                small_sample=count < SMALL_SAMPLE_GAMES,
            )
        )
    return sorted(usage, key=lambda u: (-u.picks, -u.wins, u.champion_id))


def bans_by(rows: Sequence[GameRow]) -> list[BanUsage]:
    """An empty ban list means the source did not record bans, so those games are left out of the rate."""
    recorded = [row for row in rows if row.own.bans]
    counts = Counter(ban for row in recorded for ban in set(row.own.bans))
    return [
        BanUsage(champion_id=champion_id, count=count, rate=count / len(recorded))
        for champion_id, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    ]


def role_flex(usage: Sequence[ChampionUsage]) -> list[str]:
    return [u.champion_id for u in usage if len(u.roles) >= 2]


def preferred_pairs(rows: Sequence[GameRow]) -> list[CompPattern]:
    """Champions drafted together at least twice."""
    counts: Counter[tuple[str, str]] = Counter()
    wins: Counter[tuple[str, str]] = Counter()
    for row in rows:
        for pair in combinations(sorted(pick.champion_id for pick in row.own.picks), 2):
            counts[pair] += 1
            wins[pair] += row.own.win
    frequent = sorted((p for p in counts if counts[p] >= 2), key=lambda p: (-counts[p], -wins[p], p))
    return [CompPattern(champion_ids=list(p), count=counts[p], wins=wins[p]) for p in frequent[:MAX_PAIRS]]
