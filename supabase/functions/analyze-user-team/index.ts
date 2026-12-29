import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildChipContext } from '../_shared/chip-context.ts';
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Input validation schema
const requestSchema = z.object({
  fpl_team_id: z.number({
    required_error: 'FPL Team ID is required',
    invalid_type_error: 'FPL Team ID must be a number'
  }).int({ message: 'FPL Team ID must be an integer' }).positive({ message: 'FPL Team ID must be positive' }).max(100000000, { message: 'FPL Team ID is too large' }),
  // Internal database ID; it need not equal an official event number (1-38).
  gameweek_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  refresh_only: z.boolean().optional().default(false),
  // MCP can run the same engine without refreshing saved squads or suggestions.
  chip_only: z.boolean().optional().default(false),
});

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // Public capability metadata only. Older deployments reject an empty GET before
  // doing any work, so MCP can verify chip_only support without risking a refresh.
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ capabilities: { chip_only: true } }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await req.json();

    // Validate input
    const parseResult = requestSchema.safeParse(body);
    if (!parseResult.success) {
      console.error('Validation error:', parseResult.error.errors);
      return new Response(JSON.stringify({
        error: 'Invalid input',
        details: parseResult.error.errors.map(e => ({ field: e.path.join('.'), message: e.message }))
      }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const { fpl_team_id, gameweek_id, refresh_only, chip_only } = parseResult.data;

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars');
      return new Response(JSON.stringify({ error: 'Server misconfiguration' }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Try to resolve the invoking user from the Authorization header (access token)
    const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : undefined;
    let invokingUser: any = null;
    if (accessToken) {
      try {
        const { data: userData, error: userErr } = await supabase.auth.getUser(accessToken);
        if (userErr) console.warn('Failed to get user from token:', userErr);
        invokingUser = userData?.user ?? null;
      } catch (e) {
        console.warn('Error fetching user from token', e);
      }
    }

    if (!invokingUser) {
      console.warn('No authenticated user found in request');
      return new Response(JSON.stringify({ error: 'Unauthorized - missing or invalid auth token' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    console.log(`Fetching user team: ${fpl_team_id} for gameweek: ${gameweek_id}`);

    // Use browser-like headers — some FPL endpoints block minimal bot headers
    const fplHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': 'https://fantasy.premierleague.com/',
      'Origin': 'https://fantasy.premierleague.com'
    };

    // Fetch user's FPL team data from FPL API (try once, retry on 403)
    let entryResponse = await fetch(`https://fantasy.premierleague.com/api/entry/${fpl_team_id}/`, { headers: fplHeaders });
    if (!entryResponse.ok && entryResponse.status === 403) {
      const body = await entryResponse.text().catch(() => '');
      console.warn(`FPL returned 403 on first attempt: ${body}`);
      // Retry with the same headers once in case of transient block
      entryResponse = await fetch(`https://fantasy.premierleague.com/api/entry/${fpl_team_id}/`, { headers: fplHeaders });
    }

    if (!entryResponse.ok) {
      const body = await entryResponse.text().catch(() => '');
      console.error(`Failed to fetch FPL team: ${entryResponse.status}`, body);
      throw new Error(`Failed to fetch FPL team: ${entryResponse.status}. ${body ? 'Remote message: ' + body : 'Please check your FPL ID or that the FPL API is reachable from this environment.'}`);
    }

    const entryData = await entryResponse.json();
    console.log(`Team found: ${entryData.name}`);

    // Get the next gameweek (for planning) or current if next not available
    let targetGwId = gameweek_id;
    if (!targetGwId) {
      // First try to get the next gameweek (the one we're planning for)
      const { data: nextGw } = await supabase
        .from('gameweeks')
        .select('id, fpl_id')
        .eq('is_next', true)
        .maybeSingle();

      if (nextGw) {
        targetGwId = nextGw.id;
      } else {
        // Fallback to current gameweek if next isn't set
        const { data: currentGw } = await supabase
          .from('gameweeks')
          .select('id, fpl_id')
          .eq('is_current', true)
          .maybeSingle();
        targetGwId = currentGw?.id;
      }
    }

    console.log(`Using gameweek ID: ${targetGwId}`);

    // Get gameweek fpl_id for API calls
    const { data: gwData, error: gwError } = await supabase
      .from('gameweeks')
      .select('fpl_id')
      .eq('id', targetGwId)
      .single();

    if (chip_only && (gwError || !Number.isInteger(gwData?.fpl_id) || gwData.fpl_id < 1)) {
      return new Response(JSON.stringify({ error: 'The requested FPL gameweek could not be resolved.' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const fplGwId = gwData?.fpl_id || 1;

    // Fetch user's picks for the gameweek - try target gameweek first, then fallback to most recent
    let picksData: any = null;
    let actualPicksGw = fplGwId;

    const fetchPicks = async (gw: number) => {
      const res = await fetch(
        `https://fantasy.premierleague.com/api/entry/${fpl_team_id}/event/${gw}/picks/`,
        { headers: fplHeaders }
      );
      if (!res.ok) return null;
      return await res.json();
    };

    // First try target gameweek
    picksData = await fetchPicks(fplGwId);

    // If no picks for target gameweek, find the most recent gameweek with picks
    if (!picksData?.picks?.length) {
      console.log(`No picks found for GW ${fplGwId}, searching for most recent picks...`);

      // Get the current event from entry data to know the latest available gameweek
      const currentEvent = entryData.current_event || fplGwId;

      // Try to fetch picks from the most recent completed gameweek
      for (let gw = currentEvent; gw >= 1; gw--) {
        const fallbackData = await fetchPicks(gw);
        if (fallbackData?.picks?.length) {
          picksData = fallbackData;
          actualPicksGw = gw;
          console.log(`Found picks from GW ${gw}`);
          break;
        }
      }
    }

    if (!picksData?.picks?.length) {
      const seasonHasStarted = typeof entryData.current_event === 'number' && entryData.current_event > 0;
      const message = seasonHasStarted
        ? 'No public squad was found for this team. Please confirm the team has been saved on the FPL website and try again after the gameweek deadline.'
        : 'Your FPL Team ID is valid, but FPL has not made its squad picks public yet. Team imports become available after the first gameweek deadline.';

      console.warn(`Team ${fpl_team_id} has no publicly available picks: ${message}`);
      return new Response(JSON.stringify({ error: message, code: 'PICKS_NOT_PUBLIC' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`Using team picks from GW ${actualPicksGw}, analyzing for GW ${fplGwId}`);

    // Fetch user's transfer history (best-effort)
    let transfersData: any[] | null = null;
    try {
      const transfersResponse = await fetch(
        `https://fantasy.premierleague.com/api/entry/${fpl_team_id}/transfers/`,
        { headers: fplHeaders }
      );
      if (transfersResponse.ok) {
        transfersData = await transfersResponse.json();
      }
    } catch (e) {
      console.warn('Failed to fetch transfer history (non-blocking):', e);
    }

    // Map FPL player IDs to our player IDs
    const fplPlayerIds = picksData?.picks?.map((p: any) => p.element) || [];

    const { data: ourPlayers } = await supabase
      .from('players')
      .select('id, fpl_id, web_name, position, price, form, total_points, team_id, teams:team_id(short_name)')
      .in('fpl_id', fplPlayerIds);

    const fplToOurId = new Map(ourPlayers?.map(p => [p.fpl_id, p.id]) || []);
    const ourPlayerIds = fplPlayerIds
      .map((fplId: number) => fplToOurId.get(fplId))
      .filter((v: any) => typeof v === 'number');

    // Derive actual starting XI from picks (position 1-11 are starters)
    const sortedPicks = [...(picksData?.picks || [])].sort((a: any, b: any) => a.position - b.position);
    const startingFplIds = sortedPicks.filter((p: any) => p.position <= 11).map((p: any) => p.element);
    const benchFplIds = sortedPicks.filter((p: any) => p.position > 11).map((p: any) => p.element);

    const startingOurIds: number[] = startingFplIds
      .map((id: number) => fplToOurId.get(id))
      .filter((v: any) => typeof v === 'number');

    const benchOurIds: number[] = benchFplIds
      .map((id: number) => fplToOurId.get(id))
      .filter((v: any) => typeof v === 'number');

    // Find captain and vice captain
    const captainFplId = picksData?.picks?.find((p: any) => p.is_captain)?.element;
    const viceCaptainFplId = picksData?.picks?.find((p: any) => p.is_vice_captain)?.element;

    const captainOurId: number | null = (typeof captainFplId === 'number' ? (fplToOurId.get(captainFplId) ?? null) : null);
    const viceCaptainOurId: number | null = (typeof viceCaptainFplId === 'number' ? (fplToOurId.get(viceCaptainFplId) ?? null) : null);

    // Keep at most one row per user + team id
    const { data: existingTeam } = await supabase
      .from('user_teams')
      .select('id, chips_available')
      .eq('user_id', invokingUser.id)
      .eq('fpl_team_id', fpl_team_id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if ((refresh_only || chip_only) && !existingTeam) {
      return new Response(JSON.stringify({ error: 'This team is no longer imported. Import it again to analyze it.' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fetch chip history from the history endpoint
    let historyData: any = null;
    try {
      let historyResponse = await fetch(
        `https://fantasy.premierleague.com/api/entry/${fpl_team_id}/history/`,
        { headers: fplHeaders }
      );

      if (!historyResponse.ok && historyResponse.status === 403) {
        const body = await historyResponse.text().catch(() => '');
        console.warn(`FPL history returned 403 on first attempt: ${body}`);
        historyResponse = await fetch(
          `https://fantasy.premierleague.com/api/entry/${fpl_team_id}/history/`,
          { headers: fplHeaders }
        );
      }

      if (historyResponse.ok) {
        historyData = await historyResponse.json();
      } else {
        const body = await historyResponse.text().catch(() => '');
        console.warn(`Failed to fetch chip history: ${historyResponse.status}`, body);
      }
    } catch (e) {
      console.warn('Failed to fetch chip history (non-blocking):', e);
    }

    // Restored pre-PR #2 chip decisions use the existing stored predictions.
    // Get predictions for the gameweek
    const { data: predictions } = await supabase
      .from('player_predictions')
      .select(`
        *,
        player:player_id (
          id, web_name, position, price, form, total_points, team_id,
          teams:team_id (short_name)
        )
      `)
      .eq('gameweek_id', targetGwId)
      .order('predicted_points', { ascending: false });

    // Get user's current players with predictions
    const userPlayerPreds = predictions?.filter(p =>
      ourPlayerIds.includes(p.player_id)
    ) || [];

    // Get all other players not in user's team
    const otherPlayerPreds = predictions?.filter(p =>
      !ourPlayerIds.includes(p.player_id)
    ) || [];

    const chipContext = buildChipContext({
      history: historyData, picks: picksData, targetEvent: fplGwId, picksEvent: actualPicksGw,
      squadIds: ourPlayerIds, predictions: predictions || [], savedChips: existingTeam?.chips_available,
    });
    const chipsAvailable = chipContext.availability
      .filter(chip => chip.state === 'available').map(chip => chip.chip_name);


    // Disabled December 29, 2026: PR #2 chip-analysis overhaul.
    // Preserved as comments so it can be reviewed or restored without executing.
    //     const chipContext = await buildChipContext({
    //       supabase, headers: fplHeaders, history: historyData, transfers: transfersData,
    //       entry: entryData, picks: picksData, picksEvent: actualPicksGw, targetEvent: fplGwId,
    //       squadIds: ourPlayerIds, startingIds: startingOurIds, benchIds: benchOurIds,
    //     });
    //     const chipsAvailable = chipContext.availability
    //       .filter(chip => chip.state === 'available' || chip.state === 'active')
    //       .map(chip => chip.chip_name);

    if (chip_only) {
      return new Response(JSON.stringify(chipContext), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Save or update user team (scoped to the authenticated user)
    const userTeamData = {
      fpl_team_id,
      user_id: invokingUser.id,
      team_name: entryData.name,
      overall_rank: entryData.summary_overall_rank,
      overall_points: entryData.summary_overall_points,
      gameweek_points: entryData.summary_event_points,
      free_transfers: chipContext.free_transfers,
      bank: (picksData?.entry_history?.bank || 0) / 10,
      active_chip: picksData?.active_chip,
      chips_available: chipsAvailable,
      // Disabled PR #2: chips_available: chipContext.availability.some(chip => chip.state === 'unknown') ? null : chipsAvailable,
      player_ids: ourPlayerIds,
      captain_id: captainOurId,
      vice_captain_id: viceCaptainOurId,
      updated_at: new Date().toISOString(),
    };

    let savedTeam: any = null;

    if (existingTeam?.id) {
      const { data, error } = await supabase
        .from('user_teams')
        .update(userTeamData)
        .eq('id', existingTeam.id)
        .select()
        .single();

      if (error) {
        console.error('Error updating team:', error);
        throw error;
      }
      savedTeam = data;
    } else {
      const { data, error } = await supabase
        .from('user_teams')
        .insert(userTeamData)
        .select()
        .single();

      if (error) {
        console.error('Error saving team:', error);
        throw error;
      }
      savedTeam = data;
    }

    console.log('Team saved, generating transfer suggestions...');

    // Transfer/lineup rules remain separate from the restored legacy chip rules.
    let aiResult: any = generateTeamAnalysis(userPlayerPreds, otherPlayerPreds);
    aiResult.chip_analysis = chipContext.chips.filter(chip => chipsAvailable.includes(chip.chip_name));
    // Disabled PR #2: aiResult.chip_analysis = chipContext.chips;

    // Normalize team comparison so numbers are stable and match the Optimal Team page
    const predictedByPlayerId = new Map<number, number>();
    (predictions || []).forEach((p: any) => {
      if (typeof p?.player_id === 'number') predictedByPlayerId.set(p.player_id, p.predicted_points || 0);
    });

    const effectiveStartingXI = (startingOurIds.length === 11)
      ? startingOurIds
      : ourPlayerIds.slice(0, 11);

    const sumStarting = effectiveStartingXI.reduce((sum: number, id: number) => sum + (predictedByPlayerId.get(id) || 0), 0);
    const captainBonus = (captainOurId && effectiveStartingXI.includes(captainOurId))
      ? (predictedByPlayerId.get(captainOurId) || 0)
      : 0;

    const currentPredictedPoints = Math.round((sumStarting + captainBonus) * 10) / 10;

    const { data: optimalRow } = await supabase
      .from('optimal_teams')
      .select('total_predicted_points')
      .eq('gameweek_id', targetGwId)
      .maybeSingle();

    const optimalPotentialPoints = Math.round(((optimalRow?.total_predicted_points ?? 0) as number) * 10) / 10;
    const performanceDiff = optimalPotentialPoints > 0
      ? Math.round((currentPredictedPoints / optimalPotentialPoints) * 100)
      : 0;

    aiResult = {
      ...(aiResult || {}),
      team_comparison: {
        current_predicted_points: currentPredictedPoints,
        optimal_potential_points: optimalPotentialPoints,
        performance_diff: performanceDiff,
      },
    };

    // Save transfer suggestions
    if (aiResult?.transfers?.length > 0) {
      // Clear old suggestions
      await supabase
        .from('transfer_suggestions')
        .delete()
        .eq('user_team_id', savedTeam.id);

      // Insert new suggestions
      const suggestionsToInsert = aiResult.transfers.map((t: any) => ({
        user_team_id: savedTeam.id,
        gameweek_id: targetGwId,
        player_out_id: t.player_out_id,
        player_in_id: t.player_in_id,
        priority: t.priority,
        points_impact: t.points_impact,
        reason: t.reason,
      }));

      await supabase
        .from('transfer_suggestions')
        .insert(suggestionsToInsert);
    }

    // Persist the restored legacy fields. Keep scoped atomic upserts compatible
    // with already-applied PR #2 migrations, clearing obsolete v2 projections.
    const { error: chipSaveError } = await supabase.from('chip_analysis').upsert(
      chipContext.chips.map(chip => ({
        user_team_id: savedTeam.id, gameweek_id: targetGwId, chip_name: chip.chip_name,
        success_percentage: chip.success_percentage, recommendation: chip.recommendation,
        analysis: chip.analysis, expected_gain: null, horizon: null,
        analysis_version: chipContext.meta.version, details: chip, metadata: chipContext.meta,
      })),
      { onConflict: 'user_team_id,gameweek_id,chip_name' },
    );
    if (chipSaveError) throw chipSaveError;


    // Disabled December 29, 2026: PR #2 chip-analysis overhaul.
    // Preserved as comments so it can be reviewed or restored without executing.
    //     // Preserve independent gameweeks and full candidate/explanation detail; concurrent refreshes upsert.
    //     const { error: chipSaveError } = await supabase.from('chip_analysis').upsert(
    //       chipContext.chips.map(chip => ({
    //         user_team_id: savedTeam.id,
    //         gameweek_id: targetGwId,
    //         chip_name: chip.chip_name,
    //         success_percentage: null,
    //         recommendation: chip.recommendation,
    //         analysis: chip.analysis,
    //         expected_gain: chip.expected_gain,
    //         horizon: chip.horizon,
    //         analysis_version: chipContext.meta.version,
    //         details: chip,
    //         metadata: chipContext.meta,
    //       })),
    //       { onConflict: 'user_team_id,gameweek_id,chip_name' },
    //     );
    //     if (chipSaveError) throw chipSaveError;
    //

    // Get predictions for user's players to include in response
    const playerPredictionsMap: Record<number, number> = {};
    userPlayerPreds.forEach(pred => {
      if (pred.player_id) {
        playerPredictionsMap[pred.player_id] = pred.predicted_points;
      }
    });

    // Build gameweek history for actual vs predicted comparison
    // historyData.current contains an array of each gameweek played
    const gameweekHistoryRaw: Array<{ event: number; points: number; total_points: number; rank: number }> =
      Array.isArray(historyData?.current) ? historyData.current : [];

    // Map fpl gameweek fpl_id -> internal gameweek id
    const { data: gameweekMapping } = await supabase
      .from('gameweeks')
      .select('id, fpl_id, name');

    const fplIdToGw = new Map<number, { id: number; name: string }>();
    gameweekMapping?.forEach((gw) => {
      fplIdToGw.set(gw.fpl_id, { id: gw.id, name: gw.name });
    });

    // Fetch player predictions for all gameweeks to calculate user's team predicted points
    const { data: allPlayerPredictions } = await supabase
      .from('player_predictions')
      .select('gameweek_id, player_id, predicted_points');

    // Group predictions by gameweek
    const predictionsByGw = new Map<number, Map<number, number>>();
    allPlayerPredictions?.forEach((pred) => {
      if (pred.gameweek_id !== null && pred.player_id !== null) {
        if (!predictionsByGw.has(pred.gameweek_id)) {
          predictionsByGw.set(pred.gameweek_id, new Map());
        }
        predictionsByGw.get(pred.gameweek_id)!.set(pred.player_id, pred.predicted_points);
      }
    });

    // Fetch actual bench points from FPL history if available
    const benchPointsByGw: Record<number, number> = {};
    if (Array.isArray(historyData?.current)) {
      historyData.current.forEach((gw: any) => {
        // FPL API provides points_on_bench in the history
        if (typeof gw.points_on_bench === 'number') {
          benchPointsByGw[gw.event] = gw.points_on_bench;
        }
      });
    }

    // For each gameweek, calculate predicted points based on user's team at that time
    // We use the current team roster since we don't have historical picks per gameweek stored
    const gameweekHistory = gameweekHistoryRaw.map((gw) => {
      const gwInfo = fplIdToGw.get(gw.event);
      let predictedPoints: number | null = null;

      if (gwInfo) {
        const gwPreds = predictionsByGw.get(gwInfo.id);
        if (gwPreds) {
          // Sum predictions for user's players (use first 11 as starting XI approximation)
          const startingPlayers = ourPlayerIds.slice(0, 11);
          let sum = 0;
          let hasAnyPrediction = false;
          startingPlayers.forEach((playerId: number) => {
            const pred = gwPreds.get(playerId);
            if (pred !== undefined) {
              sum += pred;
              hasAnyPrediction = true;
            }
          });
          // Add captain bonus (first player assumed captain for historical)
          if (captainOurId && startingPlayers.includes(captainOurId)) {
            const captainPred = gwPreds.get(captainOurId);
            if (captainPred !== undefined) sum += captainPred;
          }
          if (hasAnyPrediction) {
            predictedPoints = Math.round(sum * 10) / 10;
          }
        }
      }

      return {
        gameweek: gw.event,
        gameweek_name: gwInfo?.name ?? `GW${gw.event}`,
        actual_points: gw.points,
        predicted_points: predictedPoints,
        cumulative_points: gw.total_points,
        rank: gw.rank,
        bench_points: benchPointsByGw[gw.event] ?? 0,
      };
    });

    return new Response(JSON.stringify({
      success: true,
      requested_gameweek_id: targetGwId,
      chip_analysis_meta: chipContext.meta,
      team: savedTeam,
      transfers: aiResult?.transfers || [],
      suggested_lineup: aiResult?.suggested_lineup || [],
      starting_xi: (startingOurIds.length === 11 ? startingOurIds : []),
      chip_analysis: aiResult?.chip_analysis || [],
      team_comparison: aiResult?.team_comparison || null,
      user_players: ourPlayers,
      player_predictions: playerPredictionsMap,
      gameweek_history: gameweekHistory,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Error in analyze-user-team:', error);
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : 'Unknown error'
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

function generateTeamAnalysis(
  userPlayerPreds: any[],
  otherPlayerPreds: any[]
) {
  // Simple fallback: find lowest performing players and suggest replacements
  const sortedUserPlayers = [...userPlayerPreds].sort((a, b) => a.predicted_points - b.predicted_points);
  const sortedByPoints = [...userPlayerPreds].sort((a, b) => b.predicted_points - a.predicted_points);

  const transfers: any[] = [];

  for (let i = 0; i < Math.min(3, sortedUserPlayers.length); i++) {
    const playerOut = sortedUserPlayers[i];
    const position = playerOut.player?.position;

    // Find best replacement in same position
    const replacement = otherPlayerPreds.find(p =>
      p.player?.position === position &&
      p.player?.price <= (playerOut.player?.price || 0) + 0.5
    );

    if (replacement && replacement.predicted_points > playerOut.predicted_points) {
      const impact = replacement.predicted_points - playerOut.predicted_points;
      transfers.push({
        player_out_id: playerOut.player_id,
        player_out_name: playerOut.player?.web_name,
        player_in_id: replacement.player_id,
        player_in_name: replacement.player?.web_name,
        priority: impact > 3 ? 'high' : impact > 1 ? 'medium' : 'low',
        points_impact: Math.round(impact * 10) / 10,
        reason: `${replacement.player?.web_name} has better predicted points (${replacement.predicted_points.toFixed(1)}) vs ${playerOut.player?.web_name} (${playerOut.predicted_points.toFixed(1)})`
      });
    }
  }

  // Generate suggested lineup - exactly 11 players respecting formation rules
  const suggestedLineup: number[] = [];
  const gks = sortedByPoints.filter(p => p.player?.position === 'GKP');
  const defs = sortedByPoints.filter(p => p.player?.position === 'DEF');
  const mids = sortedByPoints.filter(p => p.player?.position === 'MID');
  const fwds = sortedByPoints.filter(p => p.player?.position === 'FWD');

  // Must have exactly: 1 GK, at least 3 DEF, at least 2 MID, at least 1 FWD = 7 minimum
  // Need to fill remaining 4 spots with best available from DEF/MID/FWD
  if (gks[0]) suggestedLineup.push(gks[0].player_id);

  // Start with minimum: 3 DEF, 2 MID, 1 FWD
  defs.slice(0, 3).forEach(p => suggestedLineup.push(p.player_id));
  mids.slice(0, 2).forEach(p => suggestedLineup.push(p.player_id));
  fwds.slice(0, 1).forEach(p => suggestedLineup.push(p.player_id));

  // Fill remaining 4 spots with best available outfield players not already selected
  const remainingPlayers = [...defs.slice(3), ...mids.slice(2), ...fwds.slice(1)]
    .filter(p => p.player_id && !suggestedLineup.includes(p.player_id))
    .sort((a, b) => b.predicted_points - a.predicted_points);

  for (const p of remainingPlayers) {
    if (suggestedLineup.length >= 11) break;
    suggestedLineup.push(p.player_id);
  }

  // Calculate team comparison
  const currentPoints = userPlayerPreds.reduce((sum, p) => sum + (p.predicted_points || 0), 0);
  const topPlayers = [...otherPlayerPreds].slice(0, 15);
  const optimalPoints = topPlayers.reduce((sum, p) => sum + (p.predicted_points || 0), 0);

  return {
    transfers,
    suggested_lineup: suggestedLineup,
    team_comparison: {
      current_predicted_points: Math.round(currentPoints * 10) / 10,
      optimal_potential_points: Math.round(optimalPoints * 10) / 10,
      performance_diff: optimalPoints > 0 ? Math.round((currentPoints / optimalPoints) * 100) : 0
    }
  };
}
