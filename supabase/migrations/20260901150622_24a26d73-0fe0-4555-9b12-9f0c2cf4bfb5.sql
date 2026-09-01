ALTER TABLE public.prediction_history
  ADD COLUMN IF NOT EXISTS rmse numeric,
  ADD COLUMN IF NOT EXISTS within_two_percentage numeric,
  ADD COLUMN IF NOT EXISTS calibration_bias numeric;