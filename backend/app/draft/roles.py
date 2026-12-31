"""Assign five picks to five roles by curated role viability."""
from itertools import permutations

from app.common import ROLES, DomainError, Role

CLEAR_MARGIN = .3  # squared viability: about one flex pick (0.7) against a main role (1.0) is still unclear


def assign_roles(picks: list[str], viability: dict[str, dict[Role, float]]) -> dict[Role, str | None]:
    """Best total viability over all assignments. At most 5! = 120 of them, so brute force is fine."""
    best: tuple[float, tuple[Role, ...]] = (-1.0, ())
    for roles in permutations(ROLES, len(picks)):
        # Squaring prefers one natural fit plus one stretch over two mediocre fits.
        total = sum(viability.get(c, {}).get(r, 0.0) ** 2 for c, r in zip(picks, roles, strict=True))
        if total > best[0]:
            best = (total, roles)
    by_role = dict(zip(best[1], picks, strict=True))
    return {r: by_role.get(r) for r in ROLES}


def certain_roles(picks: list[str], viability: dict[str, dict[Role, float]]) -> list[Role | None]:
    """The role of each of five picks, or None where a different assignment is almost as good."""
    scored = [
        (sum(viability.get(c, {}).get(r, 0.0) ** 2 for c, r in zip(picks, roles, strict=True)), roles)
        for roles in permutations(ROLES, len(picks))
    ]
    top, best = max(scored, key=lambda item: item[0])
    return [
        role if viability.get(pick, {}).get(role) and all(
            top - total >= CLEAR_MARGIN for total, roles in scored if roles[i] is not role) else None
        for i, (pick, role) in enumerate(zip(picks, best, strict=True))
    ]


def check_roles(roles: dict[Role, str | None], picks: list[str]) -> None:
    assigned = [c for c in roles.values() if c]
    if len(assigned) != len(set(assigned)):
        raise DomainError("ROLE_CONFLICT", "A champion can only fill one role.")
    foreign = [c for c in assigned if c not in picks]
    if foreign:
        raise DomainError("ROLE_CONFLICT", f"{foreign[0]} was not picked by this team.")
