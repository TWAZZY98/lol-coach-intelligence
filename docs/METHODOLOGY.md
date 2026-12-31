# Method

## The problem

Under full Fearless, every champion played locks for both teams. By game 5 forty champions are gone. Preparation
stops being "which champions are strong" and becomes "which champions will still be there, and who runs out
first". Coaches need the opponent's habits, the series history and the state of the draft in one place.

## 1. Rules first

A draft is stored as an ordered list of champion ids. Phase, turn, slots and locks are derived from it by pure
functions (`backend/app/draft/rules.py`), so the board cannot show a state the rules do not allow. History belongs
to teams, not sides, which keeps soft Fearless correct after a side swap. An independent randomised check played 60
series with about 10,000 legal and illegal operations against these rules; the defect it found is fixed and tested.

## 2. Composition score

Twelve components, each 0-100, weighted by `backend/app/weights.py`.

- Front line, engage, disengage, crowd control and split push: one or two champions can supply them, so the best
  ones count most.
- Team fighting, scaling, early game and objective control: team averages, scaled so that 50 is an ordinary
  role-valid draft.
- Synergy: curated pairs (347) first, otherwise playstyle affinity with a capped effect.
- Matchups: curated counters (498) in lane, cross-role counters at a lower weight.
- Damage balance: falls once more than about 70% of the damage is physical or 65% is magic.

Components that cannot be judged yet are left out and the rest are rescaled.

## 3. Suggestions

Each open champion gets seven part scores where 50 means neutral or unknown, so an early pick with little evidence
stays near the middle. Composition is compared with the other open champions for the same role and counts for more
as the team fills up. A ban is scored as the pick it would be for the opponent.

## 4. The opponent

From imported matches MacroScout derives pick, ban and role frequencies, objective and early-game statistics, and a
playing style from named signals. DraftMaster receives them as one object (`OpponentTendencies`) and uses them to:

- value taking or banning what the opponent really plays, with win rates pulled towards 50% for small samples
- prefer champions that are good into the opponent's likely picks and against its style
- show which roles are running out of known champions as the series goes on
- draft as the opponent, for rehearsal

## 5. Honesty rules

- Rates carry the number of games and a 95% Wilson interval; other values carry the number of games.
- Unknown and zero are different values from the import to the screen.
- Reports label each line as an observation, a hypothesis or a recommendation.
- Optional AI wording sees only those lines. Text with a number, or a known champion or team name, that is not in
  them is discarded.

## Not validated yet

The weights and ratings are judgement. They have not been fitted to or tested against professional results. The next
step is to import a season of matches and measure how often the suggested picks and bans match what teams chose.
