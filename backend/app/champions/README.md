# Champion data

- `data/champions_curated.csv`: one row per champion. Hand-written coaching judgement, **not statistics**.
- `data/synergies.csv`: `a,b,strength,reason` (symmetric, strength 1-3)
- `data/counters.csv`: `champion,countered_by,strength,reason` (strength 1-3)
- `sync.py`: copies names, numeric ids, tags, difficulty and base stats from Riot Data Dragon.

Column values in `champions_curated.csv`:

`id` is the Data Dragon id (`MonkeyKing`, `Nunu`, `Renata`, `Leblanc`, `Kaisa`, `KSante`, `DrMundo`...).
`roles` is `ROLE:viability` separated by `|`, viability 0-1, e.g. `TOP:1|JUNGLE:0.5`; pro-play oriented, only
real roles, highest first. `damage` is PHYSICAL, MAGIC or MIXED. `playstyles` is a `|` list of `Playstyle`
values from `schemas.py`. `difficulty` is 1-3. The eleven ratings are integers 0-5 (see `Ratings`).
