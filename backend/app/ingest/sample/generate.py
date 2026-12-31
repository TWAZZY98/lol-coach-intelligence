"""Generates the synthetic sample dataset. Run from backend/:  python -m app.ingest.sample.generate

Everything here is invented: teams, players and results. The seed is fixed, so the output is reproducible.
Six teams play each other once (nine best-of-three and six best-of-five series) under hard Fearless rules:
a champion picked by either team is locked for the rest of the series. Each team has its own strengths and
signature picks. Some fields are left null on purpose, to show how missing data is handled.
"""

import json
import random
from dataclasses import dataclass
from datetime import date, timedelta
from itertools import combinations
from math import exp
from pathlib import Path

SEED = 20260101
OUTPUT = Path(__file__).with_name("sample_matches.json")
ROLES = ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT")


@dataclass(frozen=True)
class SampleTeam:
    name: str
    players: tuple[str, ...]  # in ROLES order
    signatures: tuple[str, ...]  # per role, favourite first, separated by spaces
    habitual_bans: tuple[str, ...]
    gold_15: int = 0  # average contribution to the gold difference at 15
    late: float = 0.0  # win chance gained in long games (log odds)
    objectives: float = 0.0  # pull on neutral objectives (log odds)
    first_blood: float = 0.0  # log odds
    minutes: int = 0  # shift of the game length
    kill_pace: float = 1.0
    grouping: float = 0.62  # target kill participation


TEAMS = (
    SampleTeam(
        "Cinder Jackals",
        ("Varkesh", "Ombrio", "Tillick", "Quennar", "Hespo"),  # early aggression
        (
            "Renekton Olaf Jayce Darius",
            "LeeSin Elise XinZhao Pantheon",
            "Leblanc Taliyah Akshan Talon",
            "Draven Kalista Lucian",
            "Pyke Nautilus Karma Leona",
        ),
        ("Azir", "Sejuani", "Jinx"),
        gold_15=1300,
        late=-0.7,
        first_blood=1.1,
        minutes=-4,
        kill_pace=1.15,
        grouping=0.58,
    ),
    SampleTeam(
        "Slow Harbor",
        ("Dunmarrow", "Isquith", "Pellune", "Orsavo", "Wickenby"),  # scaling
        (
            "Kayle Gwen Chogath DrMundo",
            "Karthus Viego Lillia Shyvana",
            "Kassadin Azir Veigar Cassiopeia",
            "Smolder KogMaw Jinx Zeri",
            "Yuumi Milio Lulu Senna",
        ),
        ("Elise", "Draven", "Renekton"),
        gold_15=-1000,
        late=1.5,
        objectives=-0.3,
        first_blood=-0.5,
        minutes=4,
        kill_pace=0.9,
        grouping=0.60,
    ),
    SampleTeam(
        "Tidewarden Union",
        ("Brastow", "Kelvane", "Morrigue", "Fennimar", "Oxtley"),  # objectives
        (
            "Rumble KSante Gnar Volibear",
            "Nunu Kindred Skarner Trundle",
            "Taliyah Corki Ahri TwistedFate",
            "Varus Ezreal Ashe Kaisa",
            "Bard Braum Nami Thresh",
        ),
        ("Kalista", "Viego", "Maokai"),
        gold_15=250,
        late=0.1,
        objectives=0.7,
    ),
    SampleTeam(
        "Marble Orchard",
        ("Hollin", "Serrowe", "Vantriss", "Duskerly", "Pimbrook"),  # team fighting
        (
            "Ornn Kennen Malphite Sion",
            "Sejuani Amumu MonkeyKing Zac",
            "Orianna Galio Neeko Annie",
            "MissFortune Xayah Samira Sivir",
            "Rell Rakan Neeko Alistar",
        ),
        ("Fiora", "Jax", "Nidalee"),
        late=0.3,
        kill_pace=1.2,
        grouping=0.72,
    ),
    SampleTeam(
        "Lantern Drift",
        ("Corviche", "Aldwen", "Nimsoe", "Rathlow", "Tressick"),  # split push
        (
            "Fiora Camille Jax Tryndamere",
            "Belveth Udyr Nocturne Trundle",
            "TwistedFate Ryze Zed Yone",
            "Tristana Ezreal Vayne",
            "Shen TahmKench Janna Bard",
        ),
        ("Malphite", "Rell", "Orianna"),
        late=0.1,
        objectives=-0.4,
        minutes=1,
        kill_pace=0.8,
        grouping=0.49,
    ),
    SampleTeam(
        "Paper Comets",
        ("Ellorant", "Jessop", "Quillam", "Strawley", "Umberlyn"),  # balanced
        (
            "Aatrox Gragas Jax Mordekaiser",
            "Vi JarvanIV Graves Diana",
            "Ahri Syndra Akali Viktor",
            "Kaisa Jhin Caitlyn Aphelios",
            "Nautilus Lulu Renata Morgana",
        ),
        ("LeeSin", "Rumble", "Yuumi"),
        gold_15=50,
        first_blood=0.0,
    ),
)
# Used when a team's signature picks for a role are banned or locked.
FALLBACK = {
    "TOP": "Aatrox Gnar KSante Sion Shen Mordekaiser Sett Irelia Riven Volibear Urgot Garen Poppy Illaoi",
    "JUNGLE": "Vi JarvanIV Maokai Hecarim Ivern Graves Diana Ekko Khazix Nocturne Poppy Zac Kayn Rammus",
    "MID": "Ahri Sylas Hwei Vex Lissandra Syndra Ekko Zoe Malzahar Swain Anivia Xerath Mel Qiyana",
    "ADC": "Ezreal Kaisa Jhin Ashe Caitlyn Varus Corki Sivir Aphelios Xayah Ziggs Twitch Senna Nilah Yunara",
    "SUPPORT": "Braum Thresh Nami Karma Leona Morgana Janna Soraka Blitzcrank Lux Zilean Taric Seraphine Sona Zyra",
}
SIGNATURE_WEIGHTS = (12, 8, 5, 4)


def chance(rng: random.Random, log_odds: float) -> bool:
    return rng.random() < 1 / (1 + exp(-log_odds))


def split(rng: random.Random, total: int, weights: list[float]) -> list[int]:
    """Distribute `total` over the weights, one at a time."""
    parts = [0] * len(weights)
    for index in rng.choices(range(len(weights)), weights, k=total):
        parts[index] += 1
    return parts


def draft(rng: random.Random, teams: tuple[SampleTeam, SampleTeam], locked: set[str]):
    """Bans and picks of both teams. `locked` holds the champions used earlier in the series."""
    gone = set(locked)
    bans: tuple[list[str], list[str]] = ([], [])
    wanted = []
    for team, opponent in zip(teams, reversed(teams), strict=True):
        habitual = [champion for champion in team.habitual_bans if rng.random() < 0.65]
        targets = [champion for signature in opponent.signatures for champion in signature.split()[:2]]
        others = [
            champion for pool in FALLBACK.values() for champion in pool.split()
        ]  # when the rest is locked
        wanted.append(habitual + rng.sample(targets, k=len(targets)) + rng.sample(others, k=len(others)))
    for _ in range(5):
        for own_bans, candidates in zip(bans, wanted, strict=True):
            own_bans.append(next(champion for champion in candidates if champion not in gone))
            gone.add(own_bans[-1])
    picks: tuple[dict, dict] = ({}, {})
    slots = [(side, role) for side in (0, 1) for role in ROLES]
    rng.shuffle(slots)
    for side, role in slots:
        signatures = teams[side].signatures[ROLES.index(role)].split()
        options = [(c, SIGNATURE_WEIGHTS[i]) for i, c in enumerate(signatures) if c not in gone]
        options += [(c, 0.4) for c in FALLBACK[role].split() if c not in gone and c not in signatures]
        choice = rng.choices([c for c, _ in options], [w for _, w in options])[0]
        picks[side][role] = choice
        gone.add(choice)
    return picks, bans


def play(rng: random.Random, blue: SampleTeam, red: SampleTeam, locked: set[str]) -> tuple[list[dict], int]:
    """One game. Returns both team records (blue first) and the duration in seconds."""
    teams = (blue, red)
    picks, bans = draft(rng, teams, locked)
    seconds = int(60 * min(47, max(23, rng.gauss(32 + blue.minutes + red.minutes, 3))))
    long_game = (seconds / 60 - 32) / 6
    gold = round(rng.gauss(blue.gold_15 - red.gold_15 + 100, 1500))
    late = blue.late - red.late
    blue_wins = chance(rng, gold / 1100 + late * (0.9 + max(0.0, long_game)))
    result = 1 if blue_wins else -1

    pace = blue.kill_pace * red.kill_pace
    early = max(2, round(rng.gauss(7 * pace, 1.8)))
    early_blue = min(early, max(0, round(early / 2 + gold / 900 + rng.gauss(0, 0.8))))
    kills_15 = (early_blue, early - early_blue)
    winner_later = max(4, round(rng.gauss(10 * pace, 2.5)))
    loser_later = max(1, round(rng.gauss(5.5 * pace, 2)))
    later = (winner_later, loser_later) if blue_wins else (loser_later, winner_later)
    kills = (kills_15[0] + later[0], kills_15[1] + later[1])

    pull = blue.objectives - red.objectives
    first = {
        "first_blood": chance(rng, blue.first_blood - red.first_blood + gold / 3000),
        "first_dragon": chance(rng, 1.2 * pull + gold / 4000),
        "first_herald": chance(rng, pull + gold / 2500),
        "first_tower": chance(rng, 0.4 * pull + gold / 1200),
        "first_baron": chance(rng, 0.8 * pull + 1.6 * result),
    }
    if 0 in kills_15:  # first blood belongs to the only team with early kills
        first["first_blood"] = kills_15[0] > 0
    dragons = min(7, max(2, round((seconds / 60 - 5) / 6.5)))
    blue_dragons = int(first["first_dragon"]) + sum(
        chance(rng, 0.9 * pull + 0.5 * result) for _ in range(dragons - 1)
    )
    grubs_blue = sum(chance(rng, 0.9 * pull + gold / 4000) for _ in range(3))
    barons = 2 if seconds > 2160 else 1
    blue_barons = int(first["first_baron"]) + (barons == 2 and chance(rng, 0.8 * pull + 1.6 * result))

    records = []
    for side, team in enumerate(teams):
        won = blue_wins == (side == 0)
        extra_towers = 1.0 if team.name == "Lantern Drift" else 0.0
        towers = (
            min(11, max(5, round(rng.gauss(8.7 + extra_towers, 1.2))))
            if won
            else min(9, max(0, round(rng.gauss(3 + 2 * extra_towers, 1.4))))
        )

        def own(blue_value: int, total: int, side: int = side) -> int:
            return blue_value if side == 0 else total - blue_value

        flags = {key: value == (side == 0) for key, value in first.items()}
        if flags["first_tower"] and towers == 0:
            towers = 1
        player_kills = split(rng, kills[side], [2.0, 2.0, 2.8, 3.2, 0.5])
        player_deaths = split(rng, kills[1 - side], [2.2, 2.0, 1.8, 1.7, 2.3])
        order = rng.sample(range(1, 6), 5)
        joined = min(0.95, max(0.1, (team.grouping * 5 - 1) / 4 + rng.gauss(0, 0.03)))
        records.append(
            {
                "name": team.name,
                "side": "BLUE" if side == 0 else "RED",
                "win": won,
                "picks": [
                    {
                        "champion_id": picks[side][role],
                        "role": role,
                        "player": team.players[i],
                        "kills": player_kills[i],
                        "deaths": player_deaths[i],
                        "assists": sum(rng.random() < joined for _ in range(kills[side] - player_kills[i])),
                        "pick_order": order[i],
                    }
                    for i, role in enumerate(ROLES)
                ],
                "bans": bans[side],
                "first_pick": None,
                **flags,
                "gold_diff_15": gold if side == 0 else -gold,
                "kills": kills[side],
                "deaths": kills[1 - side],
                "kills_15": kills_15[side],
                "deaths_15": kills_15[1 - side],
                "objectives": {
                    "dragons": own(blue_dragons, dragons),
                    "barons": own(blue_barons, barons),
                    "heralds": int(flags["first_herald"]),
                    "void_grubs": own(grubs_blue, 3),
                    "towers": towers,
                },
            }
        )
    blue_first = rng.random() < 0.5
    records[0]["first_pick"], records[1]["first_pick"] = blue_first, not blue_first
    return records, seconds


def drop_fields(rng: random.Random, records: list[dict]) -> None:
    """Blank some fields for both teams, the way a less detailed source would."""
    roll = rng.random()
    for team in records:
        if roll < 0.12:  # no timeline: nothing measured at 15 minutes
            team.update(gold_diff_15=None, kills_15=None, deaths_15=None)
        elif roll < 0.24:  # early objectives not tracked
            team["first_herald"] = None
            team["objectives"].update(heralds=None, void_grubs=None)
        elif roll < 0.32:  # only the team totals are known
            for pick in team["picks"]:
                pick.update(kills=None, deaths=None, assists=None)


def generate() -> list[dict]:
    rng = random.Random(SEED)
    by_name = {team.name: team for team in TEAMS}
    # Two rounds in which every team plays exactly once, so each team gets two best-of-five series.
    names = [team.name for team in TEAMS]
    best_of_five = {
        frozenset((names[a], names[b])) for a, b in ((0, 1), (2, 3), (4, 5), (0, 3), (1, 4), (2, 5))
    }
    fixtures = list(combinations(names, 2))
    rng.shuffle(fixtures)

    matches = []
    for number, pair in enumerate(fixtures, 1):
        best_of = 5 if frozenset(pair) in best_of_five else 3
        wins = dict.fromkeys(pair, 0)
        locked: set[str] = set()
        blue, red = pair
        for game in range(1, best_of + 1):
            records, seconds = play(rng, by_name[blue], by_name[red], locked)
            locked |= {pick["champion_id"] for team in records for pick in team["picks"]}
            winner = next(team["name"] for team in records if team["win"])
            drop_fields(rng, records)
            matches.append(
                {
                    "external_id": f"SAMPLE-S{number:02d}-G{game}",
                    "date": (date(2026, 1, 10) + timedelta(days=3 * number)).isoformat(),
                    "league": "Sample League",
                    "patch": "sample",
                    "game_in_series": game,
                    "duration_seconds": seconds,
                    "teams": records,
                }
            )
            wins[winner] += 1
            if wins[winner] > best_of // 2:
                break
            blue, red = red, blue
    return matches


def render(matches: list[dict]) -> str:
    """One match per line keeps the file small and its diffs readable."""
    lines = ",\n".join(json.dumps(match, separators=(",", ":")) for match in matches)
    return f'{{"note":"SYNTHETIC sample data. Invented teams and results.","matches":[\n{lines}\n]}}\n'


if __name__ == "__main__":
    OUTPUT.write_text(render(generate()), encoding="utf-8")
    print(f"wrote {OUTPUT}")
