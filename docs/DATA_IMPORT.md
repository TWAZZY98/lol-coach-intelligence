# Importing match data

Imports never fill gaps. A blank or missing field means "the source does not say" and stays unknown; `0` and
`false` mean the source says so. Statistics count only the games that carry the field.

| Source | Endpoint (under `/api/v1`) | Needs |
|---|---|---|
| JSON or CSV file | `POST /imports/file` (multipart: `file`, optional `name`) | nothing |
| One match by hand | `POST /imports/manual` | nothing |
| Riot API | `POST /imports/riot` | `LCI_RIOT_API_KEY` |
| Sample data | `POST /imports/sample` | nothing |
| GRID hackathon data | `GET` and `POST /imports/grid`, or one file through `/imports/file` | the data folder |

## Rules for every import

- Files are UTF-8, `.json`, `.csv` or GRID `.jsonl` / `.jsonl.zst`, up to 200 MB. The CSV format is detected from the header.
- A match is identified by its `external_id` (`game_id` / `gameid` in CSV). A match that is already stored is
  counted as a duplicate and skipped.
- Champions may be written as Data Dragon id or display name (`MonkeyKing`, `Wukong`, `Kai'Sa`, `kaisa`). An
  unknown name rejects the match. It is never guessed.
- A match with an error or a contradiction is rejected as a whole and listed with the reason (the first 200 are
  listed, all are counted). Contradictions are: a champion picked twice, two players in one role, first blood for
  both teams, or gold differences that are not opposites. The other matches are imported.
- Teams are matched by name. `Alpha` and `ALPHA` are the same team; `Alpha` and `Alpha Esports` are not.
- An empty ban list counts as "bans not recorded".
- Deleting a dataset also deletes the teams that have no other matches, and their reports.

## JSON

A list of matches, or `{"matches": [...]}`. Required: `external_id`, and for both teams `name`, `side`, `win` and
at least one pick. Everything else is optional.

```json
[{
  "external_id": "scrim-2026-01-12-g1",
  "date": "2026-01-12", "patch": "16.1", "duration_seconds": 1904,
  "teams": [
    {"name": "Alpha", "side": "BLUE", "win": true,
     "picks": [{"champion_id": "Aatrox", "role": "TOP", "player": "Ann", "kills": 3, "deaths": 1, "assists": 5},
               {"champion_id": "LeeSin", "role": "JUNGLE"}, {"champion_id": "Ahri", "role": "MID"},
               {"champion_id": "Kaisa", "role": "ADC"}, {"champion_id": "Nautilus", "role": "SUPPORT"}],
     "bans": ["Zed", "Azir"], "first_dragon": true, "gold_diff_15": 1200,
     "objectives": {"dragons": 3, "barons": 1, "towers": 9}},
    {"name": "Beta", "side": "RED", "win": false,
     "picks": [{"champion_id": "Gnar", "role": "TOP"}, {"champion_id": "Vi", "role": "JUNGLE"},
               {"champion_id": "Orianna", "role": "MID"}, {"champion_id": "Jinx", "role": "ADC"},
               {"champion_id": "Lulu", "role": "SUPPORT"}],
     "gold_diff_15": -1200, "objectives": {"dragons": 1, "barons": 0}}
  ]
}]
```

The manual endpoint takes one such match object. Each manual match becomes its own dataset, so it can be deleted
on its own. All fields are defined in `backend/app/ingest/schemas.py`.

## Simple CSV

One row per team per game, so two rows share a `game_id`. Separate with commas or semicolons.

```csv
game_id,date,team,side,win,top,jungle,mid,adc,support,ban1,first_dragon,gold_diff_15,dragons
g1,2026-01-12,Alpha,blue,1,Aatrox,Lee Sin,Ahri,Kai'Sa,Nautilus,Zed,1,1200,3
g1,2026-01-12,Beta,red,0,Gnar,Vi,Orianna,Jinx,Lulu,,0,-1200,1
```

| Columns | Meaning |
|---|---|
| `game_id`, `team`, `side`, `win`, `top`, `jungle`, `mid`, `adc`, `support` | required; `side` is blue/red, the role columns hold champions |
| `date`, `league`, `patch`, `game_in_series`, `duration_seconds` | per match; one of the two rows is enough |
| `top_player`, `jungle_player`, `mid_player`, `adc_player`, `support_player` | player names |
| `ban1` to `ban5` | champions |
| `first_pick`, `first_blood`, `first_dragon`, `first_herald`, `first_baron`, `first_tower` | 1/0 or true/false |
| `gold_diff_15`, `kills`, `deaths`, `kills_15`, `deaths_15` | team totals; `_15` means at 15 minutes |
| `dragons`, `barons`, `heralds`, `void_grubs`, `towers` | taken by this team |

An unknown column name is an error, so that a typing mistake does not turn into missing data.

## Oracle's Elixir

Professional match data is published by [Oracle's Elixir](https://oracleselixir.com/tools/downloads) (Tim
Sevenhuysen). Download a season's match data CSV there and upload it unchanged. **Credit Oracle's Elixir when you
publish anything based on it, and check the site for its current terms.** This project does not include or
redistribute the data.

Each game has 12 rows: ten for players and two with `position` = `team`. Shortened to the main columns:

```csv
gameid,datacompleteness,league,date,side,position,playername,teamname,champion,gamelength,result,teamkills,firstdragon,dragons,golddiffat15
EX_1,complete,EXL,2025-02-01,Blue,top,Ann,Alpha,Aatrox,1845,1,14,,,310
EX_1,complete,EXL,2025-02-01,Blue,team,,Alpha,,1845,1,14,1,3,1250
```

| Used from the team rows | Used from the player rows |
|---|---|
| `side`, `teamname`, `result`, `ban1`-`ban5`, `pick1`-`pick5`, `firstPick`, `teamkills`, `teamdeaths`, `firstblood`, `firstdragon`, `firstherald`, `firstbaron`, `firsttower`, `dragons`, `barons`, `heralds`, `void_grubs`, `towers`, `golddiffat15`, `killsat15`, `deathsat15` | `position` (top, jng, mid, bot, sup), `playername`, `champion`, `kills`, `deaths`, `assists` |

`gameid`, `date`, `league`, `patch`, `game` and `gamelength` describe the match. Games with `datacompleteness` =
`partial` are imported, and their blank cells stay unknown. Columns that a file does not have are treated the same
way. The column names were checked against public analyses of the files, except `firstPick`, which could not be
confirmed; without it, first pick is simply unknown.

## Riot API

Create a key at [developer.riotgames.com](https://developer.riotgames.com) and set it in `.env`. Development keys
expire after 24 hours.

```json
{"game_name": "Ann", "tag_line": "EUW", "region": "europe", "count": 10}
```

`region` is `americas`, `asia`, `europe` or `sea`. Limits of this source:

- These are public matchmaking games, not team play. The player's side is named after the Riot ID
  (`Ann#EUW`) and the other side `Opponents of <match id>`. Team-mates change from game to game, so the profile
  describes games around one player.
- First pick is not published. Bans are recorded only after champions have been synced from Data Dragon.
- Values at 15 minutes come from the match timeline and are unknown for shorter games.
- Only Summoner's Rift 5v5 games are imported; remakes are rejected.
- Rate limits are respected: short waits are retried, longer ones are reported.

## GRID

Cloud9 publishes official GRID match files for the hackathon at
[cloud9esports/stl-hackathon-2026-grid-starter](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter):
745 League of Legends series from 2025 and 2026 (LCK, LEC, LTA, LCS). No key is needed.

1. Open a terminal in the folder that **contains** this project, so the data lands next to it, not inside it.
   On Windows with the project on the Desktop: `cd $HOME\Desktop`.
2. Download the League of Legends part (about 360 MB). A full `git clone` works too, but is about 1.4 GB.

   ```
   git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
   cd stl-hackathon-2026-grid-starter
   git sparse-checkout set lol meta
   ```
3. Start the app, open **MacroScout > Match data > GRID**, choose an event (or all of them) and import.

Each event becomes its own dataset. Importing it again adds nothing twice. A single `events_<id>_grid.jsonl.zst`
can also be uploaded on the File tab.

**Licence.** The data is proprietary and may be used only for the hackathon and only while it runs, judging
included. Do not commit it, copies of it or a database that holds it, and do not serve it from a public website:
a public demo should run on the sample teams. `.gitignore` excludes the usual files. Read the
[licence](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter/blob/main/LICENSE.md) for the full terms.

What is read, and its limits:

- Results, champions, players, KDA, bans, pick order and objectives come from GRID's final state of each game.
- Gold, kills and deaths at 15 minutes come from the last event before 15:00 that has both teams' gold, at most 30
  seconds earlier.
- **GRID does not record positions.** Roles are worked out from the five champions and stay unknown where a second
  assignment is almost as good. In the 2025 and 2026 files about 8% of picks stay unknown. For players with at least
  8 known roles, 98.7% match the role that player usually has. That is a consistency check, not a proof.
- Series that GRID marks as invalid, and unfinished games, are rejected and listed.
- Teams use their most recent name, matched by GRID's team id.

Checked against all 745 series: 1,741 games in the index, 1,697 accepted, 44 in invalid series rejected. Every
winner and every kill total equals the published index.

## Sample data

Six invented teams in an invented "Sample League". The matches are synthetic, carry a sample label everywhere and
are never mixed with real teams. Some values are missing on purpose. Regenerate the file from `backend/` with
`python -m app.ingest.sample.generate`; the seed is fixed.

## Settings

Set these in `.env` in the project root. They are read by the backend only.

| Variable | Purpose |
|---|---|
| `LCI_RIOT_API_KEY` | Riot API import |
| `LCI_GRID_DATA_DIR` or `STL_DATA_DIR` | GRID data folder, if it is not next to the project |
| `LCI_ANTHROPIC_API_KEY` | optional wording of scouting reports; not needed for imports |
