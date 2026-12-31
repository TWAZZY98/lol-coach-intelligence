"""Turns a TeamProfile into a scouting report with fixed rules. No language model is involved here.

Statement kinds are strict: an observation is a number with its sample size, a hypothesis is a hedged
interpretation, a recommendation is something to do. Interpretations need MIN_GAMES games behind them.
"""

from collections.abc import Mapping, Sequence

from app.common import ROLES, Role
from app.macro.schemas import ChampionUsage, Stat, TeamProfile
from app.scouting.schemas import PriorityTarget, ReportSection, Statement

MIN_GAMES = 5
TOP_CHAMPIONS = 5
MAX_BAN_TARGETS = 5
SHRINK_GAMES = 6  # imaginary 50% games added to a champion's record
PICK_WEIGHT, WIN_WEIGHT = 0.6, 0.4
EVEN_GOLD = 400  # an average lead or deficit under this is treated as even

Names = Mapping[str, str]


def observation(text: str, n: int, *evidence: str) -> Statement:
    return Statement(kind="observation", text=text, evidence=list(evidence), n=n)


def hypothesis(text: str, n: int | None, *evidence: str) -> Statement:
    return Statement(kind="hypothesis", text=text, evidence=list(evidence), n=n)


def recommendation(text: str, *evidence: str) -> Statement:
    return Statement(kind="recommendation", text=text, evidence=list(evidence))


def percent(value: float) -> str:
    return f"{value:.0%}"


def clock(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def role_name(role: Role) -> str:
    return "ADC" if role is Role.ADC else role.value.lower()


def describe(stat: Stat) -> str:
    """'First dragon: 41% (n=17, 95% interval 22% to 64%)'"""
    if stat.unit == "rate":
        value = percent(stat.value)
    elif stat.unit == "gold":
        value = f"{stat.value:+.0f}"
    elif stat.unit == "seconds":
        value = clock(stat.value)
    else:
        value = f"{stat.value:.1f}"
    interval = (
        f", 95% interval {percent(stat.ci_low)} to {percent(stat.ci_high)}" if stat.ci_low is not None else ""
    )
    return f"{stat.label}: {value} (n={stat.n}{interval})."


def shrunk_win_rate(usage: ChampionUsage) -> float:
    """Win rate pulled towards 50%, so that two wins in two games do not look like a certainty."""
    return (usage.wins + SHRINK_GAMES / 2) / (usage.picks + SHRINK_GAMES)


def main_role(usage: ChampionUsage) -> Role | None:
    return max(usage.roles, key=lambda role: usage.roles[role]) if usage.roles else None


def ban_targets(profile: TeamProfile) -> list[PriorityTarget]:
    """score = 100 x (0.6 x pick rate + 0.4 x shrunk win rate), for champions picked at least twice."""
    games = profile.team.games
    targets = []
    for usage in (u for u in profile.champions if u.picks >= 2):
        win_rate = shrunk_win_rate(usage)
        score = 100 * (PICK_WEIGHT * usage.picks / games + WIN_WEIGHT * win_rate)
        targets.append(
            PriorityTarget(
                champion_id=usage.champion_id,
                role=main_role(usage),
                score=round(score, 1),
                reason=f"Picked in {usage.picks} of {games} games ({percent(usage.picks / games)}), {usage.wins} won. "
                f"Win rate shrunk towards 50% for the small sample: {percent(win_rate)}.",
            )
        )
    return sorted(targets, key=lambda t: (-t.score, t.champion_id))[:MAX_BAN_TARGETS]


class _Report:
    """Shared context for the section rules: the profile, a stat lookup and display names."""

    def __init__(self, profile: TeamProfile, names: Names):
        self.profile, self.team, self.names = profile, profile.team, names
        self.stats = {stat.key: stat for stat in profile.stats}
        self.targets = ban_targets(profile)

    def name(self, champion_id: str) -> str:
        return self.names.get(champion_id, champion_id)

    def listed(self, champion_ids: Sequence[str]) -> str:
        return ", ".join(self.name(c) for c in champion_ids)

    def usable(self, key: str) -> Stat | None:
        """The stat when enough games carry it to interpret it."""
        stat = self.stats[key]
        return stat if stat.value is not None and stat.n >= MIN_GAMES else None

    # --- sections ---

    def key_findings(self) -> list[Statement]:
        found = [
            observation(
                f"{self.team.name} won {self.team.wins} of {self.team.games} analysed games "
                f"({percent(self.team.wins / self.team.games)}).",
                self.team.games,
                "win_rate",
            )
        ]
        archetype = self.profile.archetype
        if archetype and archetype.key == "balanced":
            found.append(
                hypothesis(
                    "No single strategic identity stands out, so they may adapt their plan to the draft "
                    f"(confidence: {archetype.confidence}).",
                    self.team.games,
                    "archetype",
                )
            )
        elif archetype:
            found.append(
                hypothesis(
                    f"Their games point to a style built on {archetype.label.lower()} "
                    f"(confidence: {archetype.confidence}).",
                    self.team.games,
                    "archetype",
                )
            )
        if gold := self.usable("gold_diff_15"):
            found.append(observation(describe(gold), gold.n, "gold_diff_15"))
        if self.profile.champions:
            top = self.profile.champions[0]
            found.append(observation(self._usage_text(top), self.team.games, top.champion_id))
        return found

    def _usage_text(self, usage: ChampionUsage) -> str:
        role = main_role(usage)
        where = f" ({role_name(role)})" if role else ""
        return (
            f"{self.name(usage.champion_id)}{where}: picked in {usage.picks} of {self.team.games} games "
            f"({percent(usage.picks / self.team.games)}), {usage.wins} won."
        )

    def champion_priorities(self) -> list[Statement]:
        found = [
            observation(self._usage_text(usage), self.team.games, usage.champion_id)
            for usage in self.profile.champions[:TOP_CHAMPIONS]
            if usage.picks >= 2
        ]
        if not found:
            return [observation("No champion was picked more than once.", self.team.games)]
        feared = sorted(
            (u for u in self.profile.champions if u.bans_against >= 2), key=lambda u: -u.bans_against
        )[:3]
        for usage in feared:
            found.append(
                observation(
                    f"Opponents banned {self.name(usage.champion_id)} against them "
                    f"{usage.bans_against} times.",
                    self.team.games,
                    usage.champion_id,
                )
            )
        if feared:
            found.append(
                hypothesis(
                    f"Opponents seem to respect {self.listed([u.champion_id for u in feared])}, so pick "
                    "counts may understate how highly they value these champions.",
                    self.team.games,
                    *[u.champion_id for u in feared],
                )
            )
        for role in ROLES:
            pool = [u for u in self.profile.champions if role in u.roles]
            role_games = sum(u.roles[role] for u in pool)
            leaders = sorted(pool, key=lambda u: -u.roles[role])[:2]
            covered = sum(u.roles[role] for u in leaders)
            if role_games >= MIN_GAMES and len(leaders) == 2 and covered / role_games >= 0.6:
                ids = [u.champion_id for u in leaders]
                found.append(
                    observation(
                        f"In the {role_name(role)} role, {self.listed(ids)} account for {covered} of "
                        f"{role_games} games.",
                        role_games,
                        *ids,
                    )
                )
                found.append(hypothesis(f"The {role_name(role)} pool may be narrow.", role_games, *ids))
        return found

    def draft_tendencies(self) -> list[Statement]:
        found = [
            observation(
                f"They banned {self.name(ban.champion_id)} {ban.count} times ({percent(ban.rate)} of the "
                "games with recorded bans).",
                round(ban.count / ban.rate),
                ban.champion_id,
            )
            for ban in self.profile.bans_by[:3]
            if ban.count >= 2
        ]
        if not self.profile.bans_by:
            found.append(observation("Their bans are not recorded in the imported matches.", 0))
        flex = [u for u in self.profile.champions if len(u.roles) >= 2 and u.picks >= 3][:3]
        for usage in flex:
            split = ", ".join(f"{role_name(role)} {count}" for role, count in usage.roles.items())
            found.append(
                observation(
                    f"{self.name(usage.champion_id)} was played in more than one role: {split}.",
                    usage.picks,
                    usage.champion_id,
                )
            )
        if flex:
            found.append(
                hypothesis(
                    "They may use these champions to hide their lane assignments during the draft.",
                    None,
                    *[u.champion_id for u in flex],
                )
            )
        for pair in [p for p in self.profile.preferred_pairs if p.count >= 3][:2]:
            found.append(
                observation(
                    f"{self.listed(pair.champion_ids)} were drafted together {pair.count} times, "
                    f"{pair.wins} won.",
                    self.team.games,
                    *pair.champion_ids,
                )
            )
        return found + self._sides()

    def _sides(self) -> list[Statement]:
        blue, red = (self.profile.by_side[side][0] for side in ("BLUE", "RED"))
        found = [
            observation(f"{side} side {describe(stat)[0].lower()}{describe(stat)[1:]}", stat.n, "win_rate")
            for side, stat in (("Blue", blue), ("Red", red))
            if stat.value is not None
        ]
        if min(blue.n, red.n) >= MIN_GAMES and abs(blue.value - red.value) >= 0.25:
            better = "blue" if blue.value > red.value else "red"
            found.append(
                hypothesis(
                    f"They may be more comfortable on {better} side, although the sample is small.",
                    blue.n + red.n,
                    "win_rate",
                )
            )
        return found

    def macro_tendencies(self) -> list[Statement]:
        keys = (
            "early_kill_diff_15",
            "first_blood_rate",
            "first_tower_rate",
            "first_dragon_rate",
            "dragon_control",
            "first_herald_rate",
            "first_baron_rate",
            "avg_duration",
            "comeback_rate",
            "lead_conversion",
        )
        found = [
            observation(describe(self.stats[key]), self.stats[key].n, key)
            for key in keys
            if self.stats[key].value is not None
        ]
        missing = [self.stats[key] for key in keys if self.stats[key].value is None]
        if missing:
            found.append(
                observation(
                    "No value available for: " + ", ".join(s.label for s in missing) + ".",
                    0,
                    *[s.key for s in missing],
                )
            )
        partial = [
            self.stats[key]
            for key in keys
            if 0 < self.stats[key].n < self.team.games and key not in ("comeback_rate", "lead_conversion")
        ]
        if partial:
            found.append(
                observation(
                    "Recorded in only part of the games: "
                    + ", ".join(f"{s.label} ({s.n} of {self.team.games})" for s in partial)
                    + ".",
                    self.team.games,
                    *[s.key for s in partial],
                )
            )
        return found

    def potential_weaknesses(self) -> list[Statement]:
        found = []
        if (gold := self.usable("gold_diff_15")) and gold.value <= -EVEN_GOLD:
            found.append(
                hypothesis(
                    f"The early game may be a weak phase: {abs(gold.value):.0f} gold behind at 15 on "
                    "average.",
                    gold.n,
                    "gold_diff_15",
                )
            )
        if (lead := self.usable("lead_conversion")) and lead.value < 0.6:
            found.append(
                hypothesis(
                    f"They may struggle to close out leads: {percent(lead.value)} of the games in which "
                    "they were ahead at 15 were won.",
                    lead.n,
                    "lead_conversion",
                )
            )
        if (comeback := self.usable("comeback_rate")) and comeback.value < 0.25:
            found.append(
                hypothesis(
                    f"They may find it hard to recover from a deficit: {percent(comeback.value)} of the "
                    "games in which they were behind at 15 were won.",
                    comeback.n,
                    "comeback_rate",
                )
            )
        for key, what in (
            ("dragon_control", "dragons"),
            ("first_herald_rate", "the first Rift Herald"),
            ("first_baron_rate", "the first Baron"),
        ):
            if (stat := self.usable(key)) and stat.value <= 0.42:
                found.append(
                    hypothesis(f"They may give up {what} too often ({percent(stat.value)}).", stat.n, key)
                )
        if not found:
            found.append(
                hypothesis(
                    "No statistic with enough games points to a clear weakness. That may only reflect "
                    "the limited data.",
                    self.team.games,
                )
            )
        return found

    def preparation(self) -> list[Statement]:
        """Every recommendation follows from a rule above and names the figures it rests on."""
        found = []
        if self.targets:
            ids = [t.champion_id for t in self.targets[:3]]
            found.append(
                recommendation(
                    f"Decide before the draft whether to ban, pick or answer {self.listed(ids)}, the "
                    "highest-ranked ban targets.",
                    *ids,
                )
            )
        if (gold := self.usable("gold_diff_15")) and gold.value >= EVEN_GOLD:
            found.append(
                recommendation(
                    "Prepare safe lane match-ups and early jungle tracking, because they are ahead "
                    "at 15 minutes on average.",
                    "gold_diff_15",
                )
            )
        elif gold and gold.value <= -EVEN_GOLD:
            found.append(
                recommendation(
                    "Practise drafts that create a lead before 15 minutes, when they are behind on average.",
                    "gold_diff_15",
                )
            )
        if (dragons := self.usable("dragon_control")) and dragons.value >= 0.58:
            found.append(
                recommendation(
                    "Plan the setup for each dragon, or a clear trade on the other side of the map, "
                    "because they take most of them.",
                    "dragon_control",
                )
            )
        elif dragons and dragons.value <= 0.42:
            found.append(
                recommendation(
                    "Contest early dragons, because they often leave them to the opponent.", "dragon_control"
                )
            )
        if (lead := self.usable("lead_conversion")) and lead.value < 0.6:
            found.append(
                recommendation(
                    "When behind, keep the wave clear to extend the game, because their leads often "
                    "do not become wins.",
                    "lead_conversion",
                )
            )
        plans = {
            "scaling": "Practise ending the game before their late-game champions reach full strength.",
            "teamfight": "Practise poke, picks and side-lane pressure to avoid even five-against-five fights.",
            "split_push": "Rehearse who answers the side lane and when to force a fight with a numbers advantage.",
        }
        if self.profile.archetype and self.profile.archetype.key in plans:
            found.append(recommendation(plans[self.profile.archetype.key], "archetype"))
        if self.team.games < 2 * MIN_GAMES:
            found.append(recommendation("Import more matches before relying on this report.", "win_rate"))
        return found


def headline(profile: TeamProfile) -> str:
    team = profile.team
    record = f"{team.wins}-{team.games - team.wins} in {team.games} analysed games"
    if profile.archetype is None:
        return f"{team.name}: {record}, not enough data to name a style"
    return (
        f"{team.name}: {record}, style {profile.archetype.label.lower()} "
        f"({profile.archetype.confidence} confidence)"
    )


def build_sections(profile: TeamProfile, names: Names) -> list[ReportSection]:
    """`names` maps champion ids to display names. The profile must contain at least one game."""
    report = _Report(profile, names)
    return [
        ReportSection(key=key, title=title, statements=statements)
        for key, title, statements in (
            ("key_findings", "Key findings", report.key_findings()),
            ("champion_priorities", "Champion priorities", report.champion_priorities()),
            ("draft_tendencies", "Draft tendencies", report.draft_tendencies()),
            ("macro_tendencies", "Macro tendencies", report.macro_tendencies()),
            ("potential_weaknesses", "Potential weaknesses", report.potential_weaknesses()),
            ("preparation", "Preparation", report.preparation()),
        )
    ]
