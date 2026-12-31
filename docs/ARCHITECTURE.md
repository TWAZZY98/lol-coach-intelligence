# Architecture and plan

## Shape

```
React + TypeScript (Vite)                 FastAPI
 features/draft    ── /api/v1/series ──▶  draft/       pure rules engine + service
 features/series                          evaluation/  weighted composition score
 features/scouting ── /api/v1/teams  ──▶  recommend/   pick and ban suggestions
 features/reports  ── /api/v1/reports ─▶  macro/       statistics, archetypes, clustering
 api/types.gen.ts  ◀── OpenAPI schema     scouting/    reports, optional LLM wording
                                          ingest/      source adapters -> MatchRecord
                                          champions/   Data Dragon sync + curated ratings
                                          PostgreSQL (SQLite for zero-setup development)
```

Dependencies point one way: `draft` knows nothing about evaluation, `evaluation` knows nothing about
the database, and DraftMaster knows MacroScout only through one model, `OpponentTendencies`
(`recommend/schemas.py`). MacroScout produces it; the recommendation engine reads it. Either module
can be replaced without touching the other.

## Decisions

- **Draft state is an ordered action list.** Board, phase, undo, redo and Fearless locks are all derived
  from it, so they cannot disagree with each other.
- **Side and pick order are separate.** The 2026 LoL Esports "First Selection" rule lets a team choose
  side *or* draft order, so Red can have first pick.
- **Teams, not sides, own Fearless history.** Teams can swap sides between games.
- **Three kinds of number, always labelled**: Riot data, curated 0-5 ratings (judgement), and values
  computed from imported matches with their sample size.
- **Missing is not zero.** `Stat.value = null` means unavailable, and `n` counts only the games that carry
  the field.
- **The LLM is optional and never a source of facts.** It rewords existing statements; output with a number
  that is not in the input is rejected and the template text is used.
- **No Redis.** Nothing here needs it.

## Risks

| Risk | Handling |
|---|---|
| No professional telemetry | Everything works from CSV/JSON imports, the GRID hackathon files and a labelled sample dataset |
| Curated ratings are opinions | Marked as curated in the UI, held in one reviewable file, new champions are flagged as unrated |
| Data Dragon unreachable | Bundled curated catalogue still works; portraits fall back to initials |
| Small samples | Confidence intervals, small-sample flags and shrinkage in opponent scoring |
| Composition score read as win chance | Labelled as a composition score with a disclaimer; never a percentage to win |

## Priorities

1. Fearless and draft-order correctness, with tests
2. Draft board
3. Scoring and recommendations with explanations
4. Sample opponent profile feeding the recommendations
5. Reports, imports, clustering
