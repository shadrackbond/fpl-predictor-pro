-- Chip projections are explainable expected gains, not calibrated success probabilities.
ALTER TABLE public.chip_analysis
  ADD COLUMN IF NOT EXISTS expected_gain NUMERIC,
  ADD COLUMN IF NOT EXISTS horizon INTEGER,
  ADD COLUMN IF NOT EXISTS analysis_version TEXT,
  ADD COLUMN IF NOT EXISTS details JSONB,
  ADD COLUMN IF NOT EXISTS metadata JSONB;

COMMENT ON COLUMN public.chip_analysis.success_percentage IS
  'Deprecated: legacy hardcoded percentages were not measured probabilities. New writes use NULL.';
UPDATE public.chip_analysis SET success_percentage = NULL WHERE success_percentage IS NOT NULL;

-- These are disposable derived records. Retain the latest duplicate before enforcing atomic upserts.
DELETE FROM public.chip_analysis old
USING public.chip_analysis newer
WHERE old.user_team_id = newer.user_team_id
  AND old.gameweek_id = newer.gameweek_id
  AND old.chip_name = newer.chip_name
  AND old.id < newer.id;

CREATE UNIQUE INDEX IF NOT EXISTS chip_analysis_team_gameweek_chip
  ON public.chip_analysis(user_team_id, gameweek_id, chip_name);
