"""Groups teams by playing style: standardised features, KMeans, and PCA only to draw the result in 2D."""

from collections.abc import Mapping, Sequence

import numpy as np
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler

from app.macro.archetypes import signal_values
from app.macro.champion_profiles import ChampionProfile
from app.macro.rows import GameRow
from app.macro.schemas import ClusterPoint, ClusterResult

MIN_TEAMS = 6
MIN_GAMES = 8
MIN_FEATURES = 3
FEATURE_COVERAGE = 0.8  # a feature is used when this share of the teams has it
FEATURES = (
    "gold_diff_15",
    "early_kill_diff_15",
    "first_blood_rate",
    "first_dragon_rate",
    "first_baron_rate",
    "dragon_control",
    "avg_duration",
    "kills_per_game",
    "towers_per_game",
    "draft_early",
    "draft_late",
    "draft_teamfight",
    "draft_splitpush",
)
METHOD = (
    "Features standardised to mean 0 and deviation 1, grouped with KMeans (number of groups chosen by "
    "silhouette score), drawn with a two-component PCA. Axes and group numbers have no meaning of their own. "
    "With few teams the groups are only a rough guide."
)


def _unavailable(reason: str) -> ClusterResult:
    return ClusterResult(available=False, reason=reason, points=[], features=[], method=METHOD)


def cluster_teams(
    teams: Sequence[tuple[str, str, Sequence[GameRow]]], profiles: Mapping[str, ChampionProfile]
) -> ClusterResult:
    """`teams` holds (id, name, rows). The caller must not mix sample and real teams."""
    eligible = [
        (team_id, name, signal_values(rows, profiles))
        for team_id, name, rows in teams
        if len(rows) >= MIN_GAMES
    ]
    if len(eligible) < MIN_TEAMS:
        return _unavailable(
            f"Needs at least {MIN_TEAMS} teams with {MIN_GAMES} or more games; {len(eligible)} available."
        )
    features = [
        f
        for f in FEATURES
        if sum(v[f].value is not None for _, _, v in eligible) >= FEATURE_COVERAGE * len(eligible)
    ]
    complete = [t for t in eligible if all(t[2][f].value is not None for f in features)]
    if len(features) < MIN_FEATURES or len(complete) < MIN_TEAMS:
        return _unavailable("Too many statistics are missing from the imported matches to compare teams.")

    matrix = np.array([[values[f].value for f in features] for _, _, values in complete])
    standardised = StandardScaler().fit_transform(matrix)
    if len(np.unique(standardised, axis=0)) < MIN_TEAMS:
        return _unavailable("The teams are too alike to be grouped.")
    labels = max(
        (
            KMeans(n_clusters=k, n_init=10, random_state=0).fit_predict(standardised)
            for k in range(2, min(5, len(complete) - 2) + 1)
        ),
        key=lambda found: silhouette_score(standardised, found),
    )
    positions = PCA(n_components=2, random_state=0).fit_transform(standardised)
    points = [
        ClusterPoint(
            team_id=team_id, team_name=name, x=round(float(x), 3), y=round(float(y), 3), cluster=int(label)
        )
        for (team_id, name, _), (x, y), label in zip(complete, positions, labels, strict=True)
    ]
    return ClusterResult(
        available=True,
        reason=None,
        points=points,
        features=[complete[0][2][f].label for f in features],
        method=METHOD,
    )
