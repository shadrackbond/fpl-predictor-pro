# FPL Edge Accuracy Upgrade — Adaptive Ensemble v3

## Outcome

The numerical projection engine is now `adaptive-ensemble-v3.0`. It remains deterministic, fast, explainable, and independent of an LLM, but it can learn conservative ensemble weights and calibration corrections from completed gameweeks.

This upgrade improves model discipline; it does not promise perfect football forecasts. Rotation, injuries after the deadline, tactical changes, postponements, and rare match events remain inherently uncertain.

## Accuracy improvements

1. **Bayesian rate stabilization**
   - Per-90 xG, xA, goals, assists, points, bonus, BPS, saves, clean sheets, and ICT are shrunk toward position priors.
   - The prior influence falls as a player accumulates minutes.
   - This prevents a new player with one exceptional appearance from being projected as an established elite performer.

2. **Adaptive ensemble weights**
   - Four streams remain: event components, recent form, season rate, and official FPL estimate.
   - After 40 suitable scored observations, the system compares each stream using weighted MAE.
   - Recent gameweeks receive more weight, probable starters receive more weight than fringe players, and learning is capped at 60% of the final blend.
   - Position-specific weights learn from a global fallback, reducing overfitting when one position has limited history.

3. **Improved fixture modelling**
   - Home/away team attack and defence strengths are compared with opponent strengths.
   - FDR multipliers are deliberately less extreme than v2.
   - Clean-sheet probability combines fixture context with stabilized historical evidence.
   - Penalty and primary set-piece responsibilities receive small, bounded adjustments.

4. **Corrected DGW reference handling**
   - FPL's `ep_next` is an event-level estimate. V2 added it once per fixture, which could overstate double-gameweek projections.
   - V3 includes the value once while the component, form, and season streams still model each fixture separately.

5. **Recency-weighted calibration**
   - Calibration is limited to the current season.
   - Only observations produced by `adaptive-ensemble-v3.0` are allowed to tune v3, avoiding contamination from earlier model definitions.
   - Historical observations decay with a six-gameweek half-life.
   - Bias corrections are bounded to avoid chasing random outcomes.

6. **Honest evaluation pool**
   - Headline metrics evaluate players projected for at least 15 minutes plus unexpected players who actually scored.
   - Obvious non-playing zeroes no longer dominate the accuracy percentage.
   - The dashboard records MAE, median absolute error, RMSE, within-two rate, forecast-range coverage, bias, model version, and evaluation method.

## Deployment

```bash
npm ci
npm run typecheck
npm run test:model
npm run build

supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy fetch-fpl-data
supabase functions deploy generate-predictions
supabase functions deploy update-actual-results
```

After deployment:

1. Sync FPL data close to the gameweek deadline.
2. Recalculate the selected gameweek so all rows use `adaptive-ensemble-v3.0`.
3. Once the gameweek is officially finished, score it from **Model accuracy**.
4. Continue scoring completed gameweeks. Adaptive weights remain conservative until enough observations exist.

## Validation strategy

The automated regression suite checks:

- blank and double gameweeks;
- availability and minutes risk;
- easy-home versus difficult-away ordering;
- penalty-duty effect bounds;
- small-sample shrinkage;
- adaptive-weight normalization and learning direction;
- calibration direction;
- forecast floor and ceiling integrity;
- legal squad budget, position, club, and formation constraints.

For true real-world model comparison, score several future gameweeks generated before their deadlines. Do not claim an accuracy improvement from rescoring predictions created after results were known.
