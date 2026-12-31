"""Transparent composition scoring.

Every component is 0-100 and the total is their weighted average. Inputs are curated 0-5 ratings and
curated relations, so the result is a structured opinion about a draft, not a win probability.
Components that cannot say anything yet (matchups before the enemy has picked, damage balance of a
single champion) get weight 0 and the remaining weights are rescaled.
"""
from collections import Counter
from itertools import combinations

from app.champions.catalogue import Catalogue
from app.champions.schemas import Champion, DamageType, Playstyle
from app.common import ROLES, Role, Side
from app.evaluation.schemas import (
    CompEvaluation,
    Component,
    DraftEvaluation,
    Finding,
    LaneMatchup,
    PairSynergy,
)

DISCLAIMER = ("Composition scores combine curated ratings with fixed weights. They compare drafts on paper "
              "and are not win probabilities.")

WEIGHTS = {
    "synergy": .14, "matchups": .12, "crowd_control": .09, "frontline": .09, "engage": .08,
    "damage_balance": .08, "teamfight": .08, "scaling": .08, "early_game": .08, "objective": .07,
    "disengage": .05, "split_push": .04,
}

# A team needs one or two champions to supply these, so the best ones count most.
_SPECIALIST = {
    "crowd_control": ("Crowd control", "cc", (.35, .25, .2, .12, .08)),
    "frontline": ("Frontline", "frontline", (.65, .35)),
    "engage": ("Engage", "engage", (.65, .35)),
    "disengage": ("Disengage", "disengage", (.6, .4)),
    "split_push": ("Split push", "splitpush", (.8, .2)),
}
# Everybody contributes to these, so they use the team average. The two bounds map to 0 and 100 and are
# roughly the 2nd and 98th percentile of random role-valid drafts, so 50 is an ordinary composition.
_SHARED = {
    "teamfight": ("Team fighting", "teamfight"),
    "scaling": ("Scaling", "late"),
    "early_game": ("Early game", "early"),
    "objective": ("Objective control", "objective"),
}
_SHARED_RANGE = {"teamfight": (2.4, 4.4), "late": (2.8, 4.4), "mid": (3.0, 4.4), "early": (2.0, 3.8),
                 "objective": (1.6, 3.2)}
_DAMAGE_WEIGHT = {Role.TOP: 1.0, Role.JUNGLE: .9, Role.MID: 1.2, Role.ADC: 1.2, Role.SUPPORT: .4}

P = Playstyle
_AFFINITIES: list[tuple[Playstyle, Playstyle, int, str]] = [
    (P.ENGAGE, P.WOMBO, 14, "engage sets up an area ultimate"),
    (P.PROTECT, P.SCALING, 13, "protection buys time for a scaling carry"),
    (P.FRONT_TO_BACK, P.SCALING, 10, "a front line protects a scaling carry"),
    (P.PICK, P.ASSASSIN, 10, "catch tools hand an assassin its target"),
    (P.ENGAGE, P.DIVE, 9, "both reach the back line together"),
    (P.POKE, P.SIEGE, 9, "poke wears towers' defenders down"),
    (P.WOMBO, P.WOMBO, 8, "area ultimates stack"),
    (P.DIVE, P.DIVE, 7, "two divers split the peel"),
    (P.PROTECT, P.POKE, 5, "protection keeps poke at range"),
    (P.POKE, P.DIVE, -7, "one wants distance, the other wants contact"),
    (P.SPLIT_PUSH, P.WOMBO, -4, "one leaves the fight the other needs"),
]
_CURATED_PAIR = {1: 68.0, 2: 82.0, 3: 96.0}

ROLE_NAMES = {Role.TOP: "Top", Role.JUNGLE: "Jungle", Role.MID: "Mid", Role.ADC: "Bot", Role.SUPPORT: "Support"}


def clamp(x: float, low: float = 0, high: float = 100) -> float:
    return max(low, min(high, x))


def pair_synergy(cat: Catalogue, a: str, b: str) -> PairSynergy:
    known = cat.synergy(a, b)
    if known:
        return PairSynergy(a=a, b=b, score=_CURATED_PAIR[known.strength], reason=known.reason, curated=True)
    x, y = set(cat.champions[a].playstyles), set(cat.champions[b].playstyles)
    hits = [(points, why) for s, t, points, why in _AFFINITIES if (s in x and t in y) or (s in y and t in x)]
    score = clamp(45 + sum(p for p, _ in hits), 25, 72)
    reason = max(hits, key=lambda h: abs(h[0]))[1] if hits else "no particular interaction"
    return PairSynergy(a=a, b=b, score=score, reason=reason[0].upper() + reason[1:], curated=False)


def matchup(cat: Catalogue, a: str, b: str) -> tuple[float, str]:
    """Advantage of `a` over `b` in the same role, -3 to +3."""
    if win := cat.beats(a, b):
        return float(win.strength), win.reason
    if loss := cat.beats(b, a):
        return -float(loss.strength), loss.reason
    ra, rb = cat.champions[a].ratings, cat.champions[b].ratings
    if ra and rb and ra.early != rb.early:
        stronger = cat.name(a if ra.early > rb.early else b)
        return clamp((ra.early - rb.early) * .25, -.75, .75), f"No curated matchup; {stronger} is rated stronger early"
    return 0.0, "No curated matchup; rated even early"


def cross_pressure(cat: Catalogue, mine: str, theirs: list[str]) -> float:
    return sum((r.strength if (r := cat.beats(mine, t)) else 0) - (r.strength if (r := cat.beats(t, mine)) else 0)
               for t in theirs)


def damage_share(comp: dict[Role, Champion]) -> dict[str, float]:
    physical = total = 0.0
    for role, c in comp.items():
        weight = _DAMAGE_WEIGHT[role] * (.7 if c.ratings.frontline >= 4 else 1)
        total += weight
        physical += weight * {DamageType.PHYSICAL: 1, DamageType.MIXED: .5, DamageType.MAGIC: 0}[c.damage_type]
    share = physical / total if total else 0
    return {"physical": round(share, 3), "magic": round(1 - share, 3) if total else 0}


def _shared_score(attr: str, values: list[int]) -> float:
    low, high = _SHARED_RANGE[attr]
    return clamp((sum(values) / len(values) - low) / (high - low) * 100)


def _names(champions: list[Champion]) -> str:
    return " and ".join(c.name for c in champions)


def _specialist(key: str, comp: list[Champion]) -> tuple[float, str, list[str]]:
    label, attr, weights = _SPECIALIST[key]
    ranked = sorted(comp, key=lambda c: getattr(c.ratings, attr), reverse=True)
    used = weights[:len(ranked)]
    score = sum(getattr(c.ratings, attr) * w for c, w in zip(ranked, used, strict=False)) / sum(used) / 5 * 100
    top = [c for c in ranked[:2] if getattr(c.ratings, attr) >= 3]
    text = (f"{_names(top)} {'provide' if len(top) > 1 else 'provides'} most of it" if top
            else f"Nobody is rated 3 or higher for {label.lower()}")
    return score, text, [c.id for c in top]


def evaluate_comp(cat: Catalogue, side: Side, mine: dict[Role, str], theirs: dict[Role, str]) -> CompEvaluation:
    rated = {r: cat.champions[c] for r, c in mine.items() if cat.champions[c].ratings}
    champs = list(rated.values())
    n = len(champs)
    uncurated = [c for c in mine.values() if not cat.champions[c].ratings]
    if not n:
        return CompEvaluation(side=side, champion_count=len(mine), total=None, components=[], synergies=[],
                              findings=[], identity=[], damage={"physical": 0, "magic": 0},
                              power_curve={"early": 0, "mid": 0, "late": 0}, uncurated=uncurated)
    raw: dict[str, tuple[str, float | None, str, list[str]]] = {}

    pairs = [pair_synergy(cat, a.id, b.id) for a, b in combinations(champs, 2)]
    pairs.sort(key=lambda p: p.score, reverse=True)
    if pairs:
        scores = [p.score for p in pairs]
        best3 = scores[:3]
        value = (sum(best3) / len(best3) + sum(scores) / len(scores)) / 2
        best = pairs[0]
        raw["synergy"] = ("Synergy", value, f"Best pair: {cat.name(best.a)} + {cat.name(best.b)}. {best.reason}",
                          [best.a, best.b])
    else:
        raw["synergy"] = ("Synergy", None, "Needs at least two champions", [])

    lanes = [(r, *matchup(cat, mine[r], theirs[r])) for r in ROLES if r in rated and theirs.get(r)]
    if theirs:
        cross = sum(cross_pressure(cat, c.id, [t for tr, t in theirs.items() if tr != r]) for r, c in rated.items())
        lane_sum = sum(adv for _, adv, _ in lanes)
        value = clamp(50 + (lane_sum + .4 * cross) * 7)
        decisive = max(lanes, key=lambda x: abs(x[1]), default=None)
        text = (f"{ROLE_NAMES[decisive[0]]}: {decisive[2]}" if decisive and abs(decisive[1]) >= 1
                else "No strong curated counter in lane")
        raw["matchups"] = ("Matchups", value, text, [mine[decisive[0]]] if decisive else [])
    else:
        raw["matchups"] = ("Matchups", None, "The enemy has not picked yet", [])

    for key in _SPECIALIST:
        raw[key] = (_SPECIALIST[key][0], *_specialist(key, champs))

    share = damage_share(rated)
    if n >= 2:
        phys = share["physical"]
        off = max(.35 - phys, phys - .7, 0)
        dominant = "physical" if phys >= .5 else "magic"
        raw["damage_balance"] = (
            "Damage balance", clamp(100 - off * 260),
            f"About {max(phys, 1 - phys):.0%} {dominant} by champion type"
            + (", so one resistance answers most of it" if off > .1 else ""), [])
    else:
        raw["damage_balance"] = ("Damage balance", None, "Needs at least two champions", [])

    for key, (label, attr) in _SHARED.items():
        values = [getattr(c.ratings, attr) for c in champs]
        top = sorted(champs, key=lambda c: getattr(c.ratings, attr), reverse=True)[:2]
        raw[key] = (label, _shared_score(attr, values),
                    f"Average rating {sum(values) / n:.1f} of 5, led by {_names(top)}", [c.id for c in top])

    active = sum(WEIGHTS[k] for k, v in raw.items() if v[1] is not None)
    components = [Component(key=k, label=raw[k][0], score=round(raw[k][1] or 0, 1),
                            weight=round(WEIGHTS[k] / active, 4) if raw[k][1] is not None else 0,
                            explanation=raw[k][2], contributors=raw[k][3]) for k in WEIGHTS]
    total = sum(raw[k][1] * WEIGHTS[k] for k in WEIGHTS if raw[k][1] is not None) / active
    curve = {p: round(_shared_score(p, [getattr(c.ratings, p) for c in champs]), 1) for p in ("early", "mid", "late")}
    return CompEvaluation(
        side=side, champion_count=len(mine), total=round(total, 1), components=components,
        synergies=[p for p in pairs if p.curated or p.score >= 55][:6],
        findings=_findings(champs, share, pairs, curve, cat), identity=_identity(champs), damage=share,
        power_curve=curve, uncurated=uncurated)


def _identity(champs: list[Champion]) -> list[str]:
    counts = Counter(p for c in champs for p in c.playstyles)
    need = 2 if len(champs) < 4 else 3
    return [p.value for p, k in counts.most_common(3) if k >= need]


def _findings(champs: list[Champion], share: dict[str, float], pairs: list[PairSynergy],
              curve: dict[str, float], cat: Catalogue) -> list[Finding]:
    out: list[Finding] = []
    if len(champs) >= 3:
        late_draft = len(champs) == 5

        def best(attr: str) -> int:
            return max(getattr(c.ratings, attr) for c in champs)

        gap = "critical" if late_draft else "warning"
        if best("frontline") < 3:
            out.append(Finding(severity=gap, text="No real front line. Carries will be reached easily."))
        if best("engage") < 3:
            out.append(Finding(severity=gap, text="No reliable engage. Fights start on the opponent's terms."))
        if sum(c.ratings.cc for c in champs) < 1.8 * len(champs):
            out.append(Finding(severity="warning", text="Little crowd control for locking targets down."))
        if best("disengage") < 3 and any(c.ratings.mobility <= 1 and c.ratings.late >= 4 for c in champs):
            out.append(Finding(severity="warning", text="An immobile carry with no strong disengage beside it."))
        top = max(share.values())
        if top >= .8:
            kind = "physical" if share["physical"] >= .5 else "magic"
            out.append(Finding(severity=gap, text=f"{top:.0%} {kind} damage. The enemy can stack one resistance."))
        if curve["late"] - curve["early"] >= 35:
            out.append(Finding(severity="warning", text="Scales well but is weak early. Plan for conceding first objectives."))
        if curve["early"] - curve["late"] >= 35:
            out.append(Finding(severity="warning", text="Strong early, falls off late. Needs to turn an early lead into objectives."))
        if best("frontline") >= 4 and best("engage") >= 4:
            out.append(Finding(severity="good", text="Has a durable front line and reliable engage."))
    for p in pairs[:2]:
        if p.curated and p.score >= 90:
            out.append(Finding(severity="good", text=f"{cat.name(p.a)} + {cat.name(p.b)}: {p.reason}"))
    return out


def evaluate_draft(cat: Catalogue, blue: dict[Role, str | None], red: dict[Role, str | None]) -> DraftEvaluation:
    b = {r: c for r, c in blue.items() if c}
    r = {k: c for k, c in red.items() if c}
    lanes = []
    for role in ROLES:
        if role in b and role in r:
            adv, why = matchup(cat, b[role], r[role])
            lanes.append(LaneMatchup(role=role, blue=b[role], red=r[role], advantage=adv, reason=why))
    return DraftEvaluation(blue=evaluate_comp(cat, Side.BLUE, b, r), red=evaluate_comp(cat, Side.RED, r, b),
                           matchups=lanes, disclaimer=DISCLAIMER)
