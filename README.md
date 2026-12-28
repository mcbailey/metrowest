# Metrowest Youth Basketball Rankings

Daily scraper + ranking pipeline for Metrowest Youth Basketball, with static JSON output and a React frontend for browsing division power rankings and team details.

## Stack

- Python 3.11+
- `requests` + `sqlite3`
- Ranking engine: Elo + Strength of Schedule (SoS)
- Frontend: Vite + React + TypeScript
- Automation: GitHub Actions + GitHub Pages

## Project Layout

- `metrowest/`: scraper, API client, DB, ranking, JSON builder, season detection
- `data/metrowest.sqlite`: local database (not in git; CI keeps it on the `data` GitHub release)
- `frontend/`: static site consuming generated JSON (`frontend/public/data`, also not in git)
- `.github/workflows/scrape_and_build.yml`: daily scrape + deploy

## Local Setup

1. Create a venv and install dependencies:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```
2. Install frontend dependencies:
   ```bash
   cd frontend
   npm install
   cd ..
   ```

3. Get a database: download the one CI uses (`gh release download data --pattern metrowest.sqlite.gz --dir data && gunzip data/metrowest.sqlite.gz`), or build one from scratch with `make backfill` (about 4 minutes for 2020-2026).

## Common Commands

- Scrape the active season and build JSON:
  ```bash
  make scrape
  ```
- Load past seasons (default 2020-2026):
  ```bash
  make backfill SEASONS=2020-2026
  ```
- Build JSON for every season from the existing SQLite (no network):
  ```bash
  make build-json
  ```
- Run unit tests:
  ```bash
  make test
  ```
- Run frontend dev server:
  ```bash
  make dev
  ```
- Build frontend production assets:
  ```bash
  make build
  ```

## Scraper CLI

```bash
python -m metrowest.scrape \
  --yrseason auto \
  --db-path data/metrowest.sqlite \
  --ranking-profile division-aware \
  --out-json frontend/public/data
```

- `--yrseason auto` (default) asks the source which seasons exist (`getClientNameYrseasonJson.php`) and scrapes the
  newest one that has divisions posted. When the league posts 2026-27 divisions, the daily job switches to it
  with no code change. A season can also be given explicitly (`2026`), as a list (`2020,2021`) or a range (`2020-2025`).
- Seasons are keyed by the year they end: `2026` is the 2025-26 season.
- `--force` re-scrapes and re-ranks even if nothing changed or the season is final.
- `--rank-only` recomputes rankings from the database without scraping (use after changing ranking settings).

### Season lifecycle

- In season: every run re-scrapes the season. Rankings and output are only rebuilt when the season's data
  actually changed (a fingerprint of divisions/teams/games is stored on the `seasons` row).
- A season is marked `final` once its last scored game is 21+ days old and nothing is scheduled ahead.
- Off-season (`auto` + current season final): the run makes three API calls, finds nothing new, and exits.
  CI then skips the deploy.
- When a new season appears, the previous one is marked final and kept for browsing.

### Ranking Profile Flag

`--ranking-profile` controls ranking math. The default is set in `metrowest/config.py` (`RankingConfig.profile`).

- `pooled` (default): one rating per team across its whole grade and gender. See "Ranking Method".
- `division-aware`, `classic`: the earlier per-division Elo profiles, kept for comparison.

### Behavior

- Discovers tiers/divisions for each grade/gender.
- Falls back to legacy endpoints if tier discovery fails.
- Upserts divisions (with the league's division code, e.g. `6MD1H` / tag `D1H`), teams, and games into SQLite.
- Records each team's town from the division schedules. Town numbers change every season, so towns are matched
  across seasons by name, after normalizing drift like "RI Cranston" / "Waltham Boys" / "Reading_BZ".
- Stores playoff brackets (`getGenderGradeGroups.php` + `getBracketGamesJson.php`). Playoff games are already in
  team schedules (week `PO`) and count toward rankings; brackets are for display.
- Fetches team schedules in parallel (6 workers).
- De-dupes by `gameno`; if missing, creates a stable hash ID.
- Marks missing-score games as `scheduled`; scored games as `final`.
- Forfeits count as the league records them: 2-0 for the winner. Double forfeits stay unscored.
- Placeholder dates (`1900-01-01`) are stored as unknown; two-digit years (`0025-11-28`) are repaired.
- Computes per-division Elo/SoS/Power and stores one snapshot per season, dated by the season's latest scored game.

## Ranking Method

Default (`pooled`, `metrowest/ranking.py: compute_pool_rankings`), for each grade/gender:

1. Fit one rating per team from every game between teams in the pool (league, non-league and playoff games;
   forfeits excluded), so cross-division results inform everyone.
2. Each division level has a learned effect; each team's own effect is shrunk toward it, so a team with few
   games stays near its division's level.
3. Power is the rating, centered at 1500 for the pool. SoS is the average Power of the opponents played.
4. Teams are ranked within their division by Power; "All divisions" sorts the same numbers.

Settings live in `RankingConfig` (`pool_*`). Backtest (ratings from games before Feb 1, predicting later games,
2021-22 to 2025-26): 74.6% of winners picked, vs 70.9% for the previous `division-aware` profile. After changing
settings, re-rank without scraping: `python -m metrowest.scrape --rank-only --out-json frontend/public/data`.

The site describes Power only in general terms (glossary: "Overall team score used for rank. It blends your game
results with the strength of teams you played.").

## JSON Output Contract

Generated under `frontend/public/data` (rebuilt from scratch each time; not committed):

- `index.json`: all seasons with label (`2025-26`), status, as-of date, and per grade/gender counts
- `{season}/search.json`: compact team list for the team/town search
- `{season}/playoffs/{gender}/{grade}.json`: playoff brackets
- `towns.json` and `towns/{slug}.json`: every town's teams in every season (used for town pages and program history)
- `{season}/{gender}/{grade}/divisions.json`
- `{season}/{gender}/{grade}/division-{divisionno}.json`
- `{season}/team-{teamno}.json`

## Site URLs

Path-based URLs (old query-string links redirect):

- `/2025-26/boys/6th`, `/2025-26/boys/6th/division-1`, `/2025-26/boys/6th/d1h`: rankings
- `/2025-26/team/44192-parkway-red`: team page (tabs: overview, games, insights, compare, history)
- `/2025-26/playoffs/boys/6th`: playoff brackets
- `/week`: schedule and scores, opening on today (`?date=` picks a week by its Saturday, `?day=` a date or `all`, `?town=` a town)
- `/towns`, `/towns/natick`: town pages, including "follow a class" (the same graduating class across seasons)

`frontend/scripts/postbuild-seo.mjs` pre-renders an `index.html` for every one of these pages (title, description,
canonical URL and a plain-HTML version of the content for crawlers), plus the sitemap and redirect stubs for old
`/team/<id>` links. Its URL helpers mirror `frontend/src/paths.ts`.

## GitHub Actions

One workflow, `.github/workflows/scrape_and_build.yml`:

- **Daily at 11:00 UTC**: downloads the database from the `data` release, runs `--yrseason auto`, and if anything
  changed uploads the database back and deploys. Off-season it stops after the check.
- **Push to `main`** (frontend, scraper or workflow changes): rebuilds the site from the stored database and deploys.
- **Manual run**: scrape + deploy; tick `force` to re-scrape and re-rank.

Data never goes into git. The workflow uses `GITHUB_TOKEN` only; no secrets are required.
