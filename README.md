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
