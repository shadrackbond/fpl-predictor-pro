/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { z } from 'https://deno.land/x/zod@v3.22.4/mod.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const requestSchema = z.object({ gameweek_id: z.number().int().positive().max(100) });
const round = (value: number, digits = 1) => {
  const power = 10 ** digits;
  return Math.round(value * power) / power;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const parsed = requestSchema.safeParse(await req.json());
    if (!parsed.success) return json({ error: 'Invalid gameweek id' }, 400);

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { gameweek_id } = parsed.data;
    const { data: gameweek, error: gameweekError } = await supabase
      .from('gameweeks')
      .select('*')
      .eq('id', gameweek_id)
      .single();

    if (gameweekError || !gameweek) throw new Error('Gameweek not found');
    if (!gameweek.finished) {
      return json({ error: 'This gameweek is not finished. Sync FPL data after the final match before scoring the model.' }, 409);
    }

    const liveResponse = await fetch(`https://fantasy.premierleague.com/api/event/${gameweek.fpl_id}/live/`);
    if (!liveResponse.ok) throw new Error(`FPL live API returned ${liveResponse.status}`);
    const liveData = await liveResponse.json();

    const [{ data: players, error: playerError }, { data: predictions, error: predictionError }] = await Promise.all([
      supabase.from('players').select('id, fpl_id'),
      supabase.from('player_predictions').select('*').eq('gameweek_id', gameweek_id),
    ]);
    if (playerError) throw playerError;
    if (predictionError) throw predictionError;
    if (!predictions?.length) throw new Error('No predictions exist for this gameweek');

    const fplIdByPlayerId = new Map((players || []).map(player => [player.id, player.fpl_id]));
    const pointsByFplId = new Map((liveData.elements || []).map((entry: any) => [entry.id, Number(entry.stats?.total_points || 0)]));
    const scored = predictions.flatMap(prediction => {
      const fplId = fplIdByPlayerId.get(prediction.player_id);
      if (!fplId || !pointsByFplId.has(fplId)) return [];
      const actual = Number(pointsByFplId.get(fplId));
      const predicted = Number(prediction.predicted_points);
      const symmetricScore = 100 * (1 - Math.abs(predicted - actual) / (Math.abs(predicted) + Math.abs(actual) + 2));
      return [{
        ...prediction,
        actual_points: actual,
        prediction_accuracy: round(Math.max(0, symmetricScore), 1),
        updated_at: new Date().toISOString(),
      }];
    });

    if (!scored.length) {
      throw new Error('No predictions could be matched to the official FPL results');
    }

    for (let index = 0; index < scored.length; index += 150) {
      const { error } = await supabase
        .from('player_predictions')
        .upsert(scored.slice(index, index + 150), { onConflict: 'player_id,gameweek_id' });
      if (error) throw error;
    }

    // Evaluate probable participants plus any surprise scorer. This prevents hundreds
    // of obvious non-player zeroes from making the headline accuracy look better.
    const activePool = scored.filter(row => Number(row.expected_minutes || 0) >= 15 || Number(row.actual_points) !== 0);
    const evaluated = activePool.length ? activePool : scored;
    const errors = evaluated.map(row => Number(row.actual_points) - Number(row.predicted_points));
    const absoluteErrors = errors.map(Math.abs).sort((a, b) => a - b);
    const mae = errors.reduce((sum, errorValue) => sum + Math.abs(errorValue), 0) / errors.length;
    const rmse = Math.sqrt(errors.reduce((sum, errorValue) => sum + errorValue ** 2, 0) / errors.length);
    const bias = errors.reduce((sum, errorValue) => sum + errorValue, 0) / errors.length;
    const correctPredictions = errors.filter(errorValue => Math.abs(errorValue) <= 2).length;
    const withinTwoPercentage = correctPredictions / errors.length * 100;
    const overallScore = evaluated.reduce((sum, row) => sum + Number(row.prediction_accuracy), 0) / evaluated.length;
    const totalPredicted = evaluated.reduce((sum, row) => sum + Number(row.predicted_points), 0);
    const totalActual = evaluated.reduce((sum, row) => sum + Number(row.actual_points), 0);
    const medianAbsoluteError = absoluteErrors.length % 2
      ? absoluteErrors[Math.floor(absoluteErrors.length / 2)]
      : (absoluteErrors[absoluteErrors.length / 2 - 1] + absoluteErrors[absoluteErrors.length / 2]) / 2;
    const intervalCoverage = evaluated.filter(row => {
      const actual = Number(row.actual_points);
      return actual >= Number(row.predicted_floor || 0) && actual <= Number(row.predicted_ceiling || row.predicted_points);
    }).length / evaluated.length * 100;
    const versionCounts = new Map<string, number>();
    for (const row of evaluated) {
      const version = row.model_version || 'legacy';
      versionCounts.set(version, (versionCounts.get(version) || 0) + 1);
    }
    const modelVersion = [...versionCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'legacy';

    const { data: optimalTeam } = await supabase
      .from('optimal_teams')
      .select('*')
      .eq('gameweek_id', gameweek_id)
      .maybeSingle();
    if (optimalTeam) {
      const actualByPlayerId = new Map(scored.map(row => [row.player_id, Number(row.actual_points)]));
      const teamActual = (optimalTeam.starting_xi || []).reduce((sum: number, playerId: number) => {
        const points = actualByPlayerId.get(playerId) || 0;
        return sum + points + (playerId === optimalTeam.captain_id ? points : 0);
      }, 0);
      const teamScore = 100 * (1 - Math.abs(Number(optimalTeam.total_predicted_points) - teamActual) /
        (Math.abs(Number(optimalTeam.total_predicted_points)) + Math.abs(teamActual) + 2));
      await supabase.from('optimal_teams').update({
        actual_points: teamActual,
        accuracy_percentage: round(Math.max(0, teamScore), 1),
        updated_at: new Date().toISOString(),
      }).eq('id', optimalTeam.id);
    }

    const { error: historyError } = await supabase.from('prediction_history').upsert({
      gameweek_id,
      total_predicted_points: round(totalPredicted),
      total_actual_points: totalActual,
      accuracy_percentage: round(overallScore, 1),
      players_analyzed: evaluated.length,
      correct_predictions: correctPredictions,
      avg_prediction_error: round(mae, 2),
      rmse: round(rmse, 2),
      median_absolute_error: round(medianAbsoluteError, 2),
      within_two_percentage: round(withinTwoPercentage, 1),
      interval_coverage_percentage: round(intervalCoverage, 1),
      calibration_bias: round(bias, 2),
      model_version: modelVersion,
      evaluation_method: 'active-player-v3',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'gameweek_id' });
    if (historyError) throw historyError;

    return json({
      success: true,
      updated_predictions: scored.length,
      players_evaluated: evaluated.length,
      accuracy_percentage: round(overallScore, 1),
      correct_predictions: correctPredictions,
      within_two_percentage: round(withinTwoPercentage, 1),
      avg_prediction_error: round(mae, 2),
      rmse: round(rmse, 2),
      median_absolute_error: round(medianAbsoluteError, 2),
      interval_coverage_percentage: round(intervalCoverage, 1),
      calibration_bias: round(bias, 2),
      model_version: modelVersion,
    });
  } catch (error) {
    console.error('Updating results failed:', error);
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
