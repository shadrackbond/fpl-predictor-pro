# FPL Edge

FPL Edge is an explainable Fantasy Premier League decision workspace. It combines official FPL data, an ensemble expected-points model, squad optimization, transfer planning, captaincy analysis, fixture difficulty, availability, price monitoring, mini-league tracking, and measured model performance.

## What changed in v3.0

- Upgraded the deterministic model to `adaptive-ensemble-v3.0`.
- Stabilizes xG, xA, goals, assists, points, bonus, saves, clean sheets, BPS, and ICT per 90 against position priors so small samples cannot dominate projections.
- Learns conservative position-specific ensemble weights from scored gameweeks using time-decayed, expected-minutes-weighted MAE.
- Uses recency-weighted bias and uncertainty calibration from the current season only.
- Corrected double-gameweek handling so the event-level official `ep_next` estimate is not counted once per fixture.
- Reduced extreme fixture multipliers and blends fixture-based clean-sheet probability with stabilized historical evidence.
- Evaluates accuracy on likely participants plus surprise scorers, instead of inflating results with obvious non-playing zeroes.
- Added model-version, median absolute error, forecast-range coverage, and evaluation-method tracking.
- Correctly handles blank and double gameweeks.
- Adds a prediction floor, ceiling, confidence score, risk level, fixture count, model version, and explainable component breakdown.
- Replaced the greedy team picker with a valid £100m optimizer that enforces 2 GKP, 5 DEF, 5 MID, 3 FWD, and no more than three players per club.
- Selects the strongest valid formation and adjusts captaincy for confidence and downside.
- Uses MAE, RMSE, within-two-points rate, calibration bias, and a symmetric model score instead of the old unstable percentage formula.
- Reorganized the interface into Squad, Analysis, Planning, and Performance workspaces.
- Added projection filters, expandable drivers, CSV export, deep-linkable workspace URLs, and lazy-loaded views.

## Prediction model

Each player projection blends four independent estimates:

1. A component model for appearances, attacking returns, clean sheets, saves, and bonus.
2. Recent FPL form, adjusted for expected minutes and fixture strength.
3. Season points per 90, adjusted for the selected gameweek.
4. The official FPL expected-points estimate as a low-weight reference.

The default blend is 52% component model, 20% recent form, 18% season rate, and 10% official estimate. After at least 40 suitable scored observations, v3 gradually adapts these weights according to each stream's time-weighted historical MAE. Learning is capped so short-term noise cannot replace the tested defaults.

The model then applies a conservative, recency-weighted position calibration. It is intentionally explainable: open any projection row to inspect its fixtures, expected minutes, stabilized rates, adaptive weights, risk flags, component values, and model version.

## Stack

- React 18, TypeScript, Vite, TanStack Query
- Tailwind CSS and Radix UI
- Supabase Auth, Postgres, and Edge Functions
- Official Fantasy Premier League API
- Recharts for model-performance visualization

## Local setup

Requirements: Node.js 20 LTS or newer, npm, a Supabase project, and the Supabase CLI for backend deployment.

```bash
npm ci
cp .env.example .env
npm run dev
```

Set these frontend variables in `.env`:

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-anon-key
```

## Deploy the backend update

Link the project and apply the new database columns before deploying the functions:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy fetch-fpl-data
supabase functions deploy generate-predictions
supabase functions deploy update-actual-results
```

The projection engine no longer needs an LLM key. Other optional AI-assistant functions in the repository may still require the provider secret already used by the project.

### Assistant availability

The assistant tries Lovable's AI gateway first, then calls Google's Gemini API
directly if the primary provider has exhausted credits, is rate limited, cannot
authenticate, times out or is temporarily unavailable. Add `GEMINI_API_KEY` in
your Supabase project's **Edge Functions → Secrets** to enable the backup. Keep
the existing `LOVABLE_API_KEY` configured. Never put provider keys in `VITE_`
variables or commit them to the repository.

Deploy the assistant backend separately from the frontend:

```bash
supabase functions deploy ai-fpl-assistant
```

The Gemini default is `gemini-3.5-flash-lite`, configurable through
`FPL_ASSISTANT_GEMINI_MODEL`. Lovable defaults to `google/gemini-3.8-flash`,
configurable through `FPL_ASSISTANT_MODEL`. To prefer direct Gemini immediately,
set `FPL_ASSISTANT_PRIMARY_PROVIDER=gemini`. Gemini also works when no Lovable key
is configured. Each question makes at most one request per configured provider,
sequentially, with a 2,048-token output cap. Warm instances temporarily skip
providers that fail. Player context is limited to 60 relevant database records.

When all configured providers are unavailable, the backend returns
explicitly labelled basic, rule-based guidance with `degraded: true` and a reason
`code`. This is not a full conversational AI answer. The frontend also handles the
older deployed backend's HTTP 402/429 errors, so updating the frontend alone can
show the correct reason and basic guidance. Network, session and deployment
errors have separate messages. Basic replies and error messages are excluded from
AI conversation history.

Run `npm run test:assistant` for the request/error/fallback regression checks.
See [assistant provider setup](docs/assistant-providers.md) for the local secret
template, deployment steps, model settings, cooldown behavior and troubleshooting.

After deployment:

1. Sign in to FPL Edge.
2. Select **Sync FPL data** to populate the new availability and per-90 fields.
3. Select the target gameweek.
4. Select **Generate projections**.
5. After a gameweek is officially finished, open **Model accuracy** and select **Score selected GW**.

Scoring an unfinished gameweek is blocked because partial live scores would create misleading accuracy and calibration data.

## Verification

```bash
npm run typecheck
npm run test:model
npm run test:chips
npm run build
```

The model verification covers blank gameweeks, doubles, unavailable players, prediction ranges, fixture ordering, set-piece effects, Bayesian small-sample stabilization, adaptive weighting, calibration, the £100m budget, position quotas, club limits, and starting-XI validity.

## Important files

- `supabase/functions/_shared/prediction-engine.ts` — pure projection and squad-optimization logic.
- `supabase/functions/generate-predictions/index.ts` — database orchestration and calibration.
- `supabase/functions/fetch-fpl-data/index.ts` — official FPL data ingestion.
- `supabase/functions/update-actual-results/index.ts` — completed-gameweek scoring.
- `supabase/migrations/20260904000000_prediction_engine_v3.sql` — v3 evaluation schema update.
- `ACCURACY_UPGRADE.md` — v3 model design, deployment, and measurement notes.
- `src/components/PredictionsTable.tsx` — projection decision table.
- `src/components/AccuracyDashboard.tsx` — model monitoring.
- `scripts/verify-prediction-engine.ts` — model regression checks.

## Disclaimer

FPL projections are probabilistic estimates, not guarantees. Late team news, tactical changes, postponed fixtures, and unexpected rotation can materially affect outcomes. Refresh official data close to the deadline.


## Chip analysis (restored legacy implementation)

The chip rules and UI from commit `af3801e` (before PR #2, December 19) are active again.
The newer v2 engine, context adapter, UI and tests are preserved as line comments in their original files.

- Triple Captain selects the highest stored predicted scorer in the imported squad. The legacy rating is 65 above 8 predicted points, otherwise 30; it recommends use only above 10. Its overall comparison searches non-owned players, as before.
- Wildcard, Free Hit and Bench Boost retain the original 45/40/35 ratings and save advice.
- Availability uses the original two-uses-per-chip history-count rule and saved/default availability fallback. The legacy free-transfer fallback is also restored.
- These ratings are fixed heuristics, not measured success probabilities. The restored UI keeps the original Success Rate display. V2 forecasts, chip windows, expected gains, expiry and readiness checks are disabled.
- Scoped cache expiry, authentication, atomic per-team/per-GW persistence and MCP read-only safeguards remain. Cache version `chips-legacy` rejects old v2 results. Existing additive database columns and the unique index remain; refreshed legacy rows clear v2 projection values.
- Chip analysis uses stored player predictions and public FPL picks/history with no AI-provider calls or keys.

Deploy the restored backend and frontend together:

```bash
supabase functions deploy analyze-user-team
npm run build
supabase functions deploy mcp
```

Publish the frontend build with the existing hosting process, and refresh analysis after deployment.
No rollback database migration is needed on an installation that already applied the v2 migration.
Run `npm run test:chips` for legacy thresholds, availability, compatibility metadata and cache checks;
`npm run test:mcp` also exercises the real handler's read-only and persistence paths.

<!-- Disabled PR #2 documentation (retained for reference only).
## Chip analysis v2

Chip recommendations are generated by `supabase/functions/_shared/chip-analysis.ts`, not an unused LLM prompt. There are no success probabilities or fixed chip percentages. The UI shows expected extra points, explicit reasons, data limitations, current availability and the usage window.

- **Availability:** reads current FPL bootstrap chip windows and authenticated-entry public chip history. Published 2025/26 and 2026/27 rules are an explicit fallback only when live window metadata is missing. Unknown history or unsupported-season rules remain unverified. Opening-gameweek restrictions, expiring half-season chips, active chips, locked deadlines and non-consecutive Free Hits are enforced. Internal database gameweek IDs are kept separate from official event numbers.
- **Forecasts:** calculates a separate ensemble projection for every scheduled gameweek in the next five using a fresh official bootstrap/fixture snapshot. Current form and availability are assumptions for future weeks. Default ensemble weights are used; these chip-only forecasts may differ from stored calibrated dashboard predictions. Missing whole-gameweek schedules are omitted rather than interpreted as 20 clubs blanking.
- **Triple Captain:** screens actual starting-XI candidates for availability, expected minutes per fixture, confidence and downside; searches all live FPL players (including owned players and new signings) for the overall comparison. Shows base xPts, the 3x total and the 1x incremental gain over normal captaincy. Double-gameweek projections already include all fixtures and are not multiplied again. Compares later opportunities only inside the same chip window.
- **Bench Boost:** uses the actual four benched picks and their minutes/availability, and compares future optimized benches. Deducts ordinary automatic substitutions for known blanks/unavailable starters, reports the gross bench contribution separately, and warns that unexpected non-appearances can reduce the remaining benefit.
- **Free Hit:** compares a budget-feasible, legal 15-player one-week draft against a no-chip baseline that first uses available free transfers. Counts blank/double fixtures and reliable starters, and checks larger later opportunities inside the same usage window.
- **Wildcard:** evaluates persistent squad weaknesses and a distinct 3–5-gameweek outlook (or all remaining weeks at season end). Its no-chip baseline includes current banked transfers and one further free move in each later week. Comparisons use valid formations and retain the three-per-club rule.
- **Budgets:** reconstructs selling values from purchase history, known initial prices and FPL half-profit rules where possible. Estimates are explicitly marked and cannot produce a definitive Use recommendation for squad-changing chips. Unknown transfer history does not become a made-up free-transfer allowance. Drafts use current prices, not forecasts of future prices, and are feasible heuristics rather than guaranteed optimal or executable transfer instructions.
- **Decision policy:** the minutes/confidence screens and point-gain thresholds are conservative, transparent heuristics; they are not calibrated probabilities. At most one chip is recommended for immediate use. Near-window expiry is included in timing advice; a useful chip is not deferred past its final usable gameweek.
- **Freshness:** removes unversioned localStorage analysis. Queries are scoped to user, team and requested internal gameweek; refresh every minute while My Team is open and on stale focus/reconnect. Syncing data or generating projections invalidates analysis. Results older than five minutes, legacy versions, failed refreshes and expired deadlines cannot show an actionable chip recommendation. Refresh-only requests cannot recreate a deleted team.
- **Persistence:** atomic per-team/per-gameweek/per-chip upserts preserve full candidates, explanations, metadata and projected gains. Old hardcoded percentages are cleared by the migration.

### Deploy this change

Apply `supabase/migrations/20261219000000_chip_analysis_v2.sql` before deploying the function and frontend:

```bash
supabase db push
supabase functions deploy analyze-user-team
npm run build
```

The function needs its existing Supabase service configuration and outbound access to the official FPL API. No AI-provider key is needed for chip analysis. A backend provider outage produces an explicit incomplete-data state rather than a guessed recommendation.

Official rules checked for this implementation:
- https://www.premierleague.com/en/news/4679879/whats-happening-with-fpl-chips-in-202627
- https://www.premierleague.com/en/news/2174900/fpl-basics-explained-how-to-use-your-chips
- https://fantasy.premierleague.com/help/faqs

`npm run test:chips` covers chip-window boundaries, unknown history, live rule overrides, opening and active chips, consecutive Free Hits, eligibility and ownership of TC candidates, double-gameweek arithmetic, bench readiness, draft constraints, free-transfer and selling-price arithmetic, multi-gameweek rebuilds, missing data and cache isolation/expiry.

-->
