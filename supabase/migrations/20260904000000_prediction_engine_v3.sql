-- Adaptive Ensemble v3: version-aware, active-player model evaluation.
ALTER TABLE public.prediction_history
  ADD COLUMN IF NOT EXISTS model_version TEXT,
  ADD COLUMN IF NOT EXISTS evaluation_method TEXT DEFAULT 'all-players-v2',
  ADD COLUMN IF NOT EXISTS median_absolute_error NUMERIC,
  ADD COLUMN IF NOT EXISTS interval_coverage_percentage NUMERIC;

CREATE INDEX IF NOT EXISTS idx_prediction_history_model_version
  ON public.prediction_history(model_version);
