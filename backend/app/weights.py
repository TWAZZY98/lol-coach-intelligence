"""Every tunable weight in one place.

Only the proportions within a table matter: `_shares` scales each table to a sum of 1, so scores stay on 0-100.
"""


def _shares(table: dict[str, float]) -> dict[str, float]:
    total = sum(table.values())
    return {key: value / total for key, value in table.items()}


# Composition score: what makes a five-champion draft good on paper.
COMPOSITION_WEIGHTS = _shares({
    "synergy": 0.26,
    "matchups": 0.12,
    "crowd_control": 0.09,
    "frontline": 0.02,
    "engage": 0.08,
    "damage_balance": 0.08,
    "teamfight": 0.30,
    "scaling": 0.08,
    "early_game": 0.08,
    "objective": 0.07,
    "disengage": 0.05,
    "split_push": 0.04,
})

# Pick suggestions for the team on turn.
PICK_WEIGHTS = _shares({
    "composition": 0.24,
    "synergy": 0.15,
    "counter": 0.21,
    "role_fit": 0.12,
    "opponent": 0.12,
    "safety": 0.06,
    "flexibility": 0.04,
})

# Ban suggestions: the same parts seen from the opponent's side, led by what the opponent really plays.
BAN_WEIGHTS = _shares({
    "opponent": 0.20,
    "counter": 0.20,
    "synergy": 0.26,
    "composition": 0.10,
    "flexibility": 0.10,
    "role_fit": 0.06,
})
