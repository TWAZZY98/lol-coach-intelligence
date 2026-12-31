"""Pick and ban recommendations.

A candidate gets several 0-100 part scores. 50 always means "neutral / no information", so an early
pick with little to go on stays near the middle instead of looking certain. The overall score is the
weighted average of the parts.
Bans reuse the same machinery from the other side: a good ban is a champion that would be a good
pick for the opponent.
"""
from dataclasses import dataclass

from app.champions.catalogue import Catalogue
from app.common import ROLES, Role, Side
from app.draft.roles import assign_roles
from app.evaluation.scoring import ROLE_NAMES, clamp, cross_pressure, evaluate_comp, matchup, pair_synergy
from app.recommend.schemas import (
    OpponentTendencies,
    PoolChampion,
    PoolOutlook,
    Recommendation,
    RecommendationSet,
    RolePool,
    ScorePart,
)
from app.weights import BAN_WEIGHTS, PICK_WEIGHTS

LABELS = {"composition": "Composition", "synergy": "Synergy", "counter": "Matchups", "role_fit": "Role fit",
          "opponent": "Opponent", "safety": "Counter risk", "flexibility": "Flexibility"}
MIN_VIABILITY = .3
METHOD = ("Weighted average of 0-100 part scores; 50 is neutral. Built from curated ratings and relations, plus "
          "imported match history when an opponent is linked. Not a win probability.")


@dataclass
class DraftView:
    """What the engine needs to know about the board."""

    side: Side                       # the side to recommend for
    action: str                      # PICK | BAN
    picks: dict[Side, list[str]]
    roles: dict[Side, dict[Role, str | None]]
    manual: dict[Side, bool]
    blocked: dict[Side, set[str]]    # champions each side cannot pick
    ban_blocked: set[str]            # champions that cannot be banned


@dataclass
class _Raw:
    champion_id: str
    role: Role
    roles_after: dict[Role, str]
    parts: dict[str, tuple[float | None, str]]
    comp_total: float
    comp_after: float
    opponent_note: str | None = None


def _times(n: int) -> str:
    return {1: "once", 2: "twice"}.get(n, f"{n} times")


def shrunk_win_rate(wins: int, picks: int) -> float:
    """Pull small samples towards 50% as if six more even games had been played."""
    return (wins + 3) / (picks + 6)


def recommend(cat: Catalogue, view: DraftView, *, tendencies: OpponentTendencies | None = None,
              opponent_side: Side | None = None, role: Role | None = None, limit: int = 8,
              only: list[str] | None = None) -> RecommendationSet:
    """`opponent_side` is the side the scouted team plays on in this game."""
    ban = view.action == "BAN"
    picker = view.side.other if ban else view.side
    blocked = view.blocked[picker] | (view.ban_blocked if ban else set())
    weights = BAN_WEIGHTS if ban else PICK_WEIGHTS
    open_roles = [r for r in ROLES if not (c := view.roles[picker].get(r))
                  or not (view.manual[picker] or cat.viability[c])]  # an unrated ally's role is only a guess

    raws = []
    for cid, champion in cat.champions.items():
        if cid in blocked or not champion.ratings:
            continue
        raw = _score(cat, view, picker, cid, role, tendencies, opponent_side, ban)
        if raw:
            raws.append(raw)

    # Composition is judged against the other open picks for the same role, not on an absolute scale.
    by_role: dict[Role, list[float]] = {}
    for raw in raws:
        by_role.setdefault(raw.role, []).append(raw.comp_total)
    # One champion says little about a composition, so the part counts for more as the team fills up.
    average = {r: sum(v) / len(v) for r, v in by_role.items()}
    before = evaluate_comp(cat, picker, _filled(view.roles[picker]), _filled(view.roles[picker.other])).total
    items = []
    for raw in raws:
        if only and raw.champion_id not in only:
            continue
        diff = raw.comp_total - average[raw.role]
        value = clamp(50 + diff * 3 * len(raw.roles_after) / 5)
        raw.parts["composition"] = (value, _composition_text(cat, raw, view, picker, diff))
        items.append(_finish(cat, raw, weights, before, picker, view, ban))
    items.sort(key=lambda i: i.score, reverse=True)
    return RecommendationSet(
        side=view.side, action=view.action, open_roles=open_roles, items=items[:limit],
        opponent_used=tendencies is not None, opponent_name=tendencies.team_name if tendencies else None,
        opponent_is_sample=bool(tendencies and tendencies.is_sample), method=METHOD)


def _filled(roles: dict[Role, str | None]) -> dict[Role, str]:
    return {r: c for r, c in roles.items() if c}


def _score(cat, view: DraftView, picker: Side, cid: str, wanted: Role | None,
           tendencies: OpponentTendencies | None, opponent_side: Side | None, ban: bool) -> _Raw | None:
    champion = cat.champions[cid]
    mine, theirs = view.picks[picker], _filled(view.roles[picker.other])
    placed = _place(cat, view, picker, cid, wanted)
    if placed is None:
        return None
    role, after = placed
    parts: dict[str, tuple[float | None, str]] = {}

    if mine:
        pairs = [pair_synergy(cat, cid, m) for m in mine]
        pairs.sort(key=lambda p: p.score, reverse=True)
        value = .6 * pairs[0].score + .4 * sum(p.score for p in pairs) / len(pairs)
        parts["synergy"] = (value, f"With {cat.name(pairs[0].b)}: {pairs[0].reason}")
    else:
        parts["synergy"] = (None, "No allied picks yet")

    if theirs:
        lane_enemy = theirs.get(role)
        lane, text = matchup(cat, cid, lane_enemy) if lane_enemy else (0.0, "")
        others = [t for r, t in theirs.items() if r != role]
        value = clamp(50 + 14 * lane + 7 * cross_pressure(cat, cid, others))
        hit = _strongest_relation(cat, cid, list(theirs.values()), value - 50)
        parts["counter"] = (value, hit or (f"Into {cat.name(lane_enemy)}: {text}" if lane_enemy
                                           else "No curated counter against their picks"))
    else:
        parts["counter"] = (None, "The enemy has not picked yet")

    fit = champion.roles[role] * 100
    parts["role_fit"] = (fit, f"{'Main' if champion.primary_role is role else 'Secondary'} role: {ROLE_NAMES[role]}")

    options = [r for r, v in champion.roles.items() if v >= .5 and not view.roles[picker].get(r)]
    parts["flexibility"] = ({0: 30, 1: 40, 2: 80}.get(len(options), 100),
                            "Hides its role: " + ", ".join(ROLE_NAMES[r] for r in options) if len(options) > 1
                            else "Shows its role straight away")

    enemy_blocked = view.blocked[picker.other] | {cid}
    if len(view.picks[picker.other]) < 5 and not theirs.get(role):
        risks = [r for r in champion.counters if r.champion_id not in enemy_blocked
                 and cat.viability.get(r.champion_id, {}).get(role, 0) >= .5]
        value = clamp(90 - 9 * sum(r.strength for r in risks))
        names = ", ".join(cat.name(r.champion_id) for r in sorted(risks, key=lambda r: -r.strength)[:3])
        parts["safety"] = (value, f"Still answerable by {names}" if risks else "No curated lane counter is open")
    else:
        parts["safety"] = (None, "The enemy can no longer answer it in lane")

    note = None
    parts["opponent"] = (None, "No scouted opponent linked")
    if tendencies and opponent_side:
        value, note = (_own_history(cat, cid, role, view, tendencies, picker) if picker is opponent_side
                       else _against_opponent(cat, cid, view, tendencies, picker, ban))
        parts["opponent"] = (value, note)

    comp = evaluate_comp(cat, picker, after, theirs)
    # Synergy and matchups have parts of their own; leave them out here to avoid counting them twice.
    own = [c for c in comp.components if c.key not in ("synergy", "matchups") and c.weight]
    comp_total = sum(c.score * c.weight for c in own) / sum(c.weight for c in own)
    return _Raw(cid, role, after, parts, comp_total, comp.total, note)


def _place(cat: Catalogue, view: DraftView, side: Side, cid: str,
           wanted: Role | None) -> tuple[Role, dict[Role, str]] | None:
    """Best role for the candidate, letting earlier flex picks move unless the coach fixed the roles."""
    viability = cat.champions[cid].roles
    current = _filled(view.roles[side])
    if len(view.picks[side]) >= 5:
        return None
    if view.manual[side] or wanted:
        free = [r for r in ROLES if r not in current and viability.get(r, 0) >= MIN_VIABILITY]
        if wanted:
            free = [r for r in free if r is wanted]
        if free:
            role = max(free, key=lambda r: viability[r])
            return role, current | {role: cid}
        if view.manual[side]:
            return None
    after = _filled(assign_roles([*view.picks[side], cid], cat.viability))
    role = next(r for r, c in after.items() if c == cid)
    if viability.get(role, 0) < MIN_VIABILITY or (wanted and role is not wanted):
        return None
    # Moving allies is fine only while everyone still ends up somewhere they are played.
    if any(cat.viability[c] and cat.viability[c].get(r, 0) < MIN_VIABILITY and current.get(r) != c
           for r, c in after.items()):
        return None
    return role, after


def _strongest_relation(cat: Catalogue, cid: str, enemies: list[str], net: float) -> str | None:
    """The relation that best explains a score, so it has to point the same way as the net result."""
    found = [(r.strength, f"Good into {cat.name(e)}: {r.reason}") for e in enemies if net >= 0 and (r := cat.beats(cid, e))]
    found += [(r.strength - .5, f"Struggles into {cat.name(e)}: {r.reason}")
              for e in enemies if net <= 0 and (r := cat.beats(e, cid))]
    return max(found)[1] if found else None


def _own_history(cat: Catalogue, cid: str, role: Role, view: DraftView, t: OpponentTendencies,
                 picker: Side) -> tuple[float, str]:
    """How much the scouted team itself likes this champion."""
    use = t.champions.get(cid)
    if not use or not use.picks:
        return 25, f"{t.team_name} did not pick it in {t.games} games"
    rate, win = use.picks / t.games, shrunk_win_rate(use.wins, use.picks)
    left = [c for c, u in t.champions.items() if u.role_counts.get(role) and c not in view.blocked[picker]]
    scarcity = 10 if cid in left and len(left) <= 3 else 0
    value = clamp(45 + 90 * min(rate, .5) + 60 * (win - .5) + scarcity)
    text = f"{t.team_name}: {use.picks} of {t.games} games, {use.wins} won"
    if scarcity:
        text += f"; one of {len(left)} known {ROLE_NAMES[role].lower()} picks still open"
    return value, text


_STYLE_ANSWERS = {
    # category -> (rating to look for, why)
    "early_aggressive": ("disengage", "blunts early aggression"),
    "scaling": ("early", "punishes a slow start"),
    "teamfight": ("disengage", "breaks up the team fights they want"),
    "objective_focused": ("objective", "contests the objectives they play for"),
    "split_push": ("engage", "forces fights while they split"),
}


def _against_opponent(cat: Catalogue, cid: str, view: DraftView, t: OpponentTendencies, picker: Side,
                      ban: bool) -> tuple[float | None, str]:
    """How useful this champion is against the scouted team's habits."""
    if ban:  # the scouted team is banning against us: use its own ban history
        if not t.ban_games:
            return None, f"No recorded bans for {t.team_name}"
        bans = t.bans_by.get(cid, 0)
        if not bans:
            return 40, f"{t.team_name} did not ban it in {t.ban_games} games"
        return clamp(50 + 100 * bans / t.ban_games), f"{t.team_name} banned it in {bans} of {t.ban_games} games"
    value, reasons = 50.0, []
    use = t.champions.get(cid)
    if use and use.picks and cid not in view.blocked[picker.other]:
        deny = 45 * min(use.picks / t.games, .5) * 2 * shrunk_win_rate(use.wins, use.picks)
        value += deny
        reasons.append((deny, f"takes away a pick {t.team_name} used in {use.picks} of {t.games} games"))
    open_to_them = [(c, u) for c, u in t.champions.items() if u.picks and c not in view.blocked[picker.other]]
    for other, u in open_to_them:
        rate = u.picks / t.games
        if good := cat.beats(cid, other):
            value += 25 * rate * good.strength
            reasons.append((25 * rate * good.strength, f"good into {cat.name(other)}, which they played {_times(u.picks)}"))
        if bad := cat.beats(other, cid):
            value -= 25 * rate * bad.strength
            reasons.append((25 * rate * bad.strength, f"exposed to {cat.name(other)}, which they played {_times(u.picks)}"))
    key = max((k for k in t.style if k in _STYLE_ANSWERS), key=lambda k: t.style[k], default=None)
    if key and t.style[key] >= .55:
        attr, why = _STYLE_ANSWERS[key]
        rating = getattr(cat.champions[cid].ratings, attr)
        bonus = (rating - 2) * 4 * t.style[key]
        value += bonus
        if rating >= 4:
            reasons.append((bonus, why))
    reasons.sort(reverse=True)
    text = "; ".join(why for _, why in reasons[:2]) or f"No link to {t.team_name}'s habits"
    return clamp(value), text[0].upper() + text[1:]


def _composition_text(cat: Catalogue, raw: _Raw, view: DraftView, picker: Side, diff: float) -> str:
    if len(raw.roles_after) == 1:
        return (f"{'Better' if diff >= 0 else 'Weaker'} all-round ratings than the average open "
                f"{ROLE_NAMES[raw.role].lower()} pick")
    before = {c.key: c for c in evaluate_comp(cat, picker, _filled(view.roles[picker]), {}).components}
    after = {c.key: c for c in evaluate_comp(cat, picker, raw.roles_after, {}).components}
    gains = sorted(((after[k].score - before[k].score, after[k].label.lower()) for k in after
                    if k not in ("synergy", "matchups") and k in before and before[k].weight), reverse=True)
    verb = "above" if diff >= 0 else "below"
    text = f"{abs(diff):.1f} points {verb} the average open {ROLE_NAMES[raw.role].lower()} pick"
    if gains and gains[0][0] >= 4:
        text += f"; adds most to {gains[0][1]}"
    return text


def _finish(cat: Catalogue, raw: _Raw, weights: dict[str, float], before: float | None, picker: Side,
            view: DraftView, ban: bool) -> Recommendation:
    parts = []
    for key, weight in weights.items():
        value, text = raw.parts[key]
        parts.append(ScorePart(key=key, label=LABELS[key], score=round(50 if value is None else value, 1),
                               weight=round(weight, 4), informed=value is not None, explanation=text))
    score = sum(p.score * weights[p.key] for p in parts)
    pushes = sorted((p for p in parts if p.informed), key=lambda p: (p.score - 50) * p.weight, reverse=True)
    # "Main role: Mid" is true of most candidates, so it only appears among the parts.
    reasons = [p.explanation for p in pushes if p.score > 55 and p.key != "role_fit"
               and not p.explanation.startswith("Still answerable")][:3]
    warnings = [p.explanation for p in reversed(pushes) if p.score < 38 and p.key != "flexibility"][:2]
    moved = [f"{cat.name(c)} moves to {ROLE_NAMES[r]}" for r, c in raw.roles_after.items()
             if c != raw.champion_id and view.roles[picker].get(r) != c]
    if not ban:
        warnings += moved[:1]
    return Recommendation(
        champion_id=raw.champion_id, role=raw.role, score=round(score, 1), parts=parts, reasons=reasons,
        warnings=warnings, composition_before=before, composition_after=raw.comp_after, opponent_note=raw.opponent_note)


# --- pool outlook ---------------------------------------------------------------------------------

def pool_outlook(cat: Catalogue, *, game_number: int, series_locked: dict[Side, set[str]], names: dict[Side, str],
                 tendencies: OpponentTendencies | None, opponent_side: Side | None) -> PoolOutlook:
    sides: dict[Side, list[RolePool]] = {}
    insights: list[str] = []
    for side in Side:
        scouted = tendencies if side is opponent_side else None
        pools = []
        for role in ROLES:
            viable = [c for c, v in cat.viability.items() if v.get(role, 0) >= .5]
            known = [PoolChampion(champion_id=c, picks=u.role_counts[role], wins=u.role_wins.get(role, 0),
                                  available=c not in series_locked[side])
                     for c, u in (scouted.champions.items() if scouted else ()) if u.role_counts.get(role)]
            known.sort(key=lambda k: -k.picks)
            left = sum(k.available for k in known)
            pressure = "unknown"
            if scouted and known:
                share = sum(k.picks for k in known if k.available) / sum(k.picks for k in known)
                pressure = "high" if left <= 2 or share < .4 else "medium" if share < .7 else "low"
            pools.append(RolePool(
                role=role, viable_left=sum(c not in series_locked[side] for c in viable), viable_total=len(viable),
                known=known[:8], known_left=left if scouted else None, pressure=pressure))
            if pressure == "high" and series_locked[side]:
                open_names = ", ".join(cat.name(k.champion_id) for k in known if k.available)
                insights.append(f"{names[side]} {ROLE_NAMES[role].lower()}: " + (
                    f"only {open_names} left from {len(known)} scouted picks. Bans here push them off their known pool."
                    if left else f"every one of their {len(known)} scouted picks is locked."))
        sides[side] = pools
    return PoolOutlook(game_number=game_number, locked_total=len(series_locked[Side.BLUE] | series_locked[Side.RED]),
                       blue=sides[Side.BLUE], red=sides[Side.RED], insights=insights)
