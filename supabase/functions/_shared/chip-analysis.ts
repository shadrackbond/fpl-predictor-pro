/* eslint-disable @typescript-eslint/no-explicit-any */
// Active implementation restored from af3801e, before PR #2 (December 19, 2026).
export const CHIP_ANALYSIS_VERSION = 'chips-legacy' as const;
export const CHIP_NAMES = ['wildcard', 'freehit', 'bboost', 'triple_captain'] as const;

export interface ChipAnalysisMeta {
  version: typeof CHIP_ANALYSIS_VERSION;
  generated_at: string;
  target_gameweek: number;
  source_picks_gameweek: number;
  warnings: string[];
}

export function analyzeLegacyChips(userPlayerPreds: any[], otherPlayerPreds: any[], chipsAvailable: string[]) {
  const sortedByPoints = [...userPlayerPreds].sort((a, b) => b.predicted_points - a.predicted_points);
  // Find best captain candidate in user's team
  const bestCandidate = sortedByPoints[0];

  // Find best overall captain candidate from ALL players
  const bestOverallCandidate = otherPlayerPreds.reduce((best, pred) =>
    pred.predicted_points > (best?.predicted_points || 0) ? pred : best
    , otherPlayerPreds[0]);

  // Enhanced chip analysis with candidates
  const chipAnalysis = chipsAvailable.map(chip => {
    if (chip === 'triple_captain') {
      return {
        chip_name: chip,
        success_percentage: bestCandidate && bestCandidate.predicted_points > 8 ? 65 : 30,
        recommendation: bestCandidate && bestCandidate.predicted_points > 10 ? 'use' : 'save',
        analysis: bestCandidate
          ? `${bestCandidate.player?.web_name} has ${bestCandidate.predicted_points.toFixed(1)} predicted points. ${bestCandidate.predicted_points > 10 ? 'Great week for TC!' : 'Consider waiting for a better opportunity.'}`
          : 'Analyze fixture difficulty for best TC timing.',
        best_candidate: bestCandidate?.player?.web_name,
        candidate_predicted_points: bestCandidate?.predicted_points,
        best_overall_candidate: bestOverallCandidate?.player?.web_name,
        best_overall_candidate_team: bestOverallCandidate?.player?.teams?.short_name,
        best_overall_candidate_points: bestOverallCandidate?.predicted_points,
      };
    }
    return {
      chip_name: chip,
      success_percentage: chip === 'wildcard' ? 45 : chip === 'freehit' ? 40 : 35,
      recommendation: 'save',
      analysis: `Consider saving ${chip} for a better opportunity. Look for blank/double gameweeks.`
    };
  });

  return chipAnalysis;
}

// Restore the history-count availability rule used before PR #2.
export function legacyChipsAvailable(historyData: any, savedChips?: string[] | null): string[] {
  const chipLimits: Record<string, number> = { wildcard: 2, freehit: 2, bboost: 2, '3xc': 2 };
  const chipNameMap: Record<string, string> = { wildcard: 'wildcard', freehit: 'freehit', bboost: 'bboost', '3xc': 'triple_captain' };
  if (historyData) {
    const chipsUsed = Array.isArray(historyData.chips) ? historyData.chips : [];
    const usedCounts = chipsUsed.reduce((counts: Record<string, number>, used: any) => {
      if (typeof used?.name === 'string') counts[used.name] = (counts[used.name] || 0) + 1;
      return counts;
    }, {});
    return Object.keys(chipLimits).filter(chip => (usedCounts[chip] || 0) < chipLimits[chip]).map(chip => chipNameMap[chip]);
  }
  return Array.isArray(savedChips) ? savedChips : [...CHIP_NAMES];
}


// Disabled December 29, 2026: PR #2 chip-analysis overhaul.
// Preserved as comments so it can be reviewed or restored without executing.
// /** Explainable chip decisions. Scores are point estimates, never success probabilities. */
// export const CHIP_ANALYSIS_VERSION = 'chips-v2';
// export const CHIP_NAMES = ['wildcard', 'freehit', 'bboost', 'triple_captain'] as const;
// export type ChipName = typeof CHIP_NAMES[number];
// const CHIP_LABELS: Record<ChipName, string> = { wildcard: 'Wildcard', freehit: 'Free Hit', bboost: 'Bench Boost', triple_captain: 'Triple Captain' };
// export type ChipState = 'available' | 'used' | 'active' | 'blocked' | 'unknown';
// export interface ChipWindow { name: ChipName; start: number; end: number; limit: number }
// export interface ChipHistory { name: string; event: number }
// export interface ChipAvailability {
//   chip_name: ChipName;
//   state: ChipState;
//   reason: string;
//   window_start: number | null;
//   window_end: number | null;
// }
// export interface ChipPlayer {
//   id: number;
//   name: string;
//   team: string;
//   team_id: number;
//   position: 'GKP' | 'DEF' | 'MID' | 'FWD';
//   price: number;
//   points: number;
//   floor: number | null;
//   ceiling: number | null;
//   expected_minutes: number | null;
//   confidence: number | null;
//   fixture_count: number;
//   difficulty: number | null;
//   status: string | null;
//   chance: number | null;
//   risk: string | null;
// }
// export interface ChipForecast { gameweek: number; players: ChipPlayer[] }
// export interface ChipCandidate {
//   id: number; name: string; team: string; points: number;
//   floor: number | null; ceiling: number | null;
//   captain_total: number; extra_points: number;
//   expected_minutes: number | null; confidence: number | null; fixture_count: number;
// }
// export interface ChipAnalysisItem {
//   chip_name: ChipName;
//   availability: ChipAvailability;
//   recommendation: 'use' | 'consider' | 'save' | 'unavailable' | 'insufficient_data';
//   analysis: string;
//   reasons: string[];
//   warnings: string[];
//   expected_gain: number | null;
//   horizon: number;
//   gain_label: string;
//   best_candidate?: ChipCandidate | null;
//   best_overall_candidate?: ChipCandidate | null;
//   best_future_gameweek?: number | null;
//   bench_points?: number | null;
//   blank_players?: number;
//   double_players?: number;
//   changes_needed?: number;
//   draft_player_ids?: number[];
// }
// export interface ChipAnalysisMeta {
//   version: string;
//   generated_at: string;
//   target_gameweek: number;
//   source_picks_gameweek: number;
//   prediction_updated_at: string | null;
//   player_synced_at: string | null;
//   deadline_time: string | null;
//   forecast_gameweeks: number[];
//   warnings: string[];
//   recommended_chip: ChipName | null;
// }
// const n = (value: number) => Math.round(value * 10) / 10;
// export const normalizeChipName = (name: string): ChipName | null =>
//   name === '3xc' ? 'triple_captain' : CHIP_NAMES.includes(name as ChipName) ? name as ChipName : null;
//
// /** Prefer live bootstrap windows; use published rules only for explicitly supported seasons. */
// export function chipWindows(chips: Array<{ name: string; start_event: number; stop_event: number; number?: number }> | null, season: string): ChipWindow[] {
//   const live = (chips || []).flatMap(chip => {
//     const name = normalizeChipName(chip.name);
//     return name && Number.isInteger(chip.start_event) && chip.start_event >= 1 && Number.isInteger(chip.stop_event) && chip.stop_event >= chip.start_event
//       ? [{ name, start: chip.start_event, end: chip.stop_event, limit: Math.max(1, chip.number || 1) }] : [];
//   });
//   if (CHIP_NAMES.every(name => live.some(window => window.name === name))) return live;
//   // https://www.premierleague.com/en/news/4679879/whats-happening-with-fpl-chips-in-202627
//   // https://www.premierleague.com/en/news/4362027 (2025/26)
//   if (!['2025/26', '2026/27'].includes(season)) return [];
//   return CHIP_NAMES.flatMap(name => [
//     { name, start: name === 'wildcard' || name === 'freehit' ? 2 : 1, end: 19, limit: 1 },
//     { name, start: 20, end: 38, limit: 1 },
//   ]);
// }
//
// export function resolveChipAvailability(input: {
//   gameweek: number; windows: ChipWindow[]; history: ChipHistory[] | null;
//   activeChip?: string | null; entryStartedEvent?: number | null; locked?: boolean;
// }): ChipAvailability[] {
//   return CHIP_NAMES.map(name => {
//     const window = input.windows.find(w => w.name === name && w.start <= input.gameweek && w.end >= input.gameweek);
//     const result: ChipAvailability = { chip_name: name, state: 'unknown', reason: '', window_start: window?.start ?? null, window_end: window?.end ?? null };
//     if (input.locked) return { ...result, state: 'blocked', reason: 'The selected gameweek deadline has passed.' };
//     if (!window) return { ...result, state: input.windows.length ? 'blocked' : 'unknown', reason: input.windows.length ? 'This chip is outside its usage window.' : 'Chip rules for this season could not be verified.' };
//     const active = normalizeChipName(input.activeChip || '');
//     if (input.activeChip && !active) return { ...result, state: 'blocked', reason: 'An unrecognized chip is already active. Confirm its status in FPL before selecting another chip.' };
//     if (active) return { ...result, state: active === name ? 'active' : 'blocked', reason: active === name ? 'Already active for this gameweek.' : 'Another chip is active; only one chip can be played per gameweek.' };
//     if (input.history === null) return { ...result, reason: 'FPL chip history could not be verified. Refresh before making a chip decision.' };
//     const used = input.history.filter(h => normalizeChipName(h.name) === name && h.event >= window.start && h.event <= window.end && h.event <= input.gameweek);
//     if (used.length >= window.limit) return { ...result, state: 'used', reason: `Used in GW${used.map(h => h.event).join(', GW')} within this window.` };
//     if ((name === 'freehit' || name === 'wildcard') && input.entryStartedEvent === input.gameweek) return { ...result, state: 'blocked', reason: 'Unlimited transfers are already available in your opening gameweek.' };
//     if (name === 'freehit' && input.history.some(h => normalizeChipName(h.name) === name && h.event === input.gameweek - 1)) return { ...result, state: 'blocked', reason: 'Free Hit cannot be played in consecutive gameweeks.' };
//     return { ...result, state: 'available', reason: `Available through GW${window.end}; unused chips in this window do not carry over.` };
//   });
// }
//
// export function reliablePlayer(p: ChipPlayer, captain = false): boolean {
//   return Number.isFinite(p.points) && p.points > 0 && p.fixture_count > 0 &&
//     (p.status === 'a' || (p.status === 'd' && p.chance !== null && p.chance >= 75)) &&
//     (p.chance === null || p.chance >= 75) && p.risk !== 'high' &&
//     p.expected_minutes !== null && p.expected_minutes / p.fixture_count >= (captain ? 65 : 60) &&
//     p.confidence !== null && p.confidence >= (captain ? 65 : 50) &&
//     (!captain || p.floor !== null);
// }
// const captainScore = (p: ChipPlayer) => p.points * .75 + (p.floor ?? 0) * .25;
// function bestCaptain(pool: ChipPlayer[]) { return pool.filter(p => reliablePlayer(p, true)).sort((a, b) => captainScore(b) - captainScore(a) || a.id - b.id)[0]; }
// const candidate = (p: ChipPlayer | undefined): ChipCandidate | null => p ? {
//   id: p.id, name: p.name, team: p.team, points: n(p.points), floor: p.floor, ceiling: p.ceiling,
//   captain_total: n(p.points * 3), extra_points: n(p.points), expected_minutes: p.expected_minutes,
//   confidence: p.confidence, fixture_count: p.fixture_count,
// } : null;
//
// /** Deduct bench points already expected to count when a starter has a known blank/unavailability. */
// function knownAutoSubPoints(starting: ChipPlayer[], bench: ChipPlayer[]): number {
//   const absent = (p: ChipPlayer) => p.fixture_count === 0 || (['i', 's', 'u', 'n'].includes(p.status || '') && (p.chance === 0 || p.points === 0));
//   const shape = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
//   starting.forEach(p => shape[p.position]++);
//   const used = new Set<number>();
//   let points = 0;
//   for (const missing of starting.filter(absent)) {
//     const replacement = bench.find(p => {
//       if (used.has(p.id) || absent(p) || !reliablePlayer(p)) return false;
//       if (missing.position === 'GKP' || p.position === 'GKP') return missing.position === p.position;
//       const next = { ...shape, [missing.position]: shape[missing.position] - 1 };
//       next[p.position]++;
//       return next.DEF >= 3 && next.MID >= 2 && next.FWD >= 1;
//     });
//     if (replacement) {
//       used.add(replacement.id);
//       points += replacement.points;
//       shape[missing.position]--;
//       shape[replacement.position]++;
//     }
//   }
//   return points;
// }
//
// /** Enumerate all legal formations; do not count unavailable players as playing coverage. */
// export function chipStartingXI(pool: ChipPlayer[]): ChipPlayer[] {
//   const byPosition = (pos: ChipPlayer['position']) => pool.filter(p => p.position === pos).sort((a, b) => b.points - a.points || a.id - b.id);
//   const options: ChipPlayer[][] = [];
//   for (let defenders = 3; defenders <= 5; defenders++) for (let midfielders = 2; midfielders <= 5; midfielders++) {
//     const forwards = 10 - defenders - midfielders;
//     if (forwards < 1 || forwards > 3) continue;
//     const selections = [byPosition('GKP').slice(0, 1), byPosition('DEF').slice(0, defenders), byPosition('MID').slice(0, midfielders), byPosition('FWD').slice(0, forwards)];
//     if (selections.every((rows, i) => rows.length === [1, defenders, midfielders, forwards][i])) options.push(selections.flat());
//   }
//   return options.sort((a, b) => totalXI(b) - totalXI(a))[0] || [];
// }
// function totalXI(xi: ChipPlayer[]) { return xi.reduce((sum, p) => sum + p.points, 0) + (bestCaptain(xi)?.points ?? Math.max(0, ...xi.map(p => p.points))); }
// const quotas = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
// export function validChipSquad(pool: ChipPlayer[], budget: number): boolean {
//   return pool.length === 15 && new Set(pool.map(p => p.id)).size === 15 &&
//     Object.entries(quotas).every(([position, count]) => pool.filter(p => p.position === position).length === count) &&
//     pool.every(p => Number.isFinite(p.price) && p.price > 0 && Number.isFinite(p.team_id)) &&
//     pool.reduce((sum, p) => sum + p.price, 0) <= budget + .001 &&
//     pool.every(p => pool.filter(x => x.team_id === p.team_id).length <= 3);
// }
//
// /** A feasible draft heuristic, not a claim of a globally optimal or executable transfer plan. */
// export function buildChipDraft(pool: ChipPlayer[], budget: number, score: (p: ChipPlayer) => number): ChipPlayer[] {
//   const candidates = [...new Map(pool.filter(p => p.price > 0 && Number.isFinite(p.price) && Number.isFinite(p.points)).map(p => [p.id, p])).values()];
//   let best: ChipPlayer[] = [];
//   for (const order of [['GKP', 'DEF', 'MID', 'FWD'], ['FWD', 'MID', 'DEF', 'GKP'], ['MID', 'DEF', 'FWD', 'GKP']] as Array<Array<ChipPlayer['position']>>) {
//     const draft: ChipPlayer[] = [];
//     for (const position of order) {
//       const cheapest = candidates.filter(p => p.position === position).sort((a, b) => a.price - b.price || score(b) - score(a));
//       for (const player of cheapest) {
//         if (draft.filter(p => p.position === position).length >= quotas[position]) break;
//         if (draft.filter(p => p.team_id === player.team_id).length < 3) draft.push(player);
//       }
//     }
//     if (!validChipSquad(draft, budget)) continue;
//     let cost = draft.reduce((sum, p) => sum + p.price, 0);
//     for (let step = 0; step < 40; step++) {
//       let swap: { index: number; player: ChipPlayer; gain: number } | null = null;
//       draft.forEach((out, index) => {
//         for (const incoming of candidates) {
//           if (out.position !== incoming.position || draft.some(p => p.id === incoming.id)) continue;
//           if (cost - out.price + incoming.price > budget + .001) continue;
//           if (draft.filter(p => p.team_id === incoming.team_id && p.id !== out.id).length >= 3) continue;
//           const gain = score(incoming) - score(out);
//           if (gain > .05 && (!swap || gain > swap.gain)) swap = { index, player: incoming, gain };
//         }
//       });
//       if (!swap) break;
//       const chosen = swap as { index: number; player: ChipPlayer; gain: number };
//       cost += chosen.player.price - draft[chosen.index].price;
//       draft[chosen.index] = chosen.player;
//     }
//     if (validChipSquad(draft, budget) && (!best.length || draft.reduce((sum, p) => sum + score(p), 0) > best.reduce((sum, p) => sum + score(p), 0))) best = draft;
//   }
//   return best;
// }
//
// function freeTransferBaseline(owned: ChipPlayer[], pool: ChipPlayer[], budget: number, transfers: number, score: (p: ChipPlayer) => number): ChipPlayer[] {
//   const squad = [...owned];
//   for (let move = 0; move < transfers; move++) {
//     let swap: { index: number; player: ChipPlayer; gain: number } | null = null;
//     squad.forEach((out, index) => pool.forEach(incoming => {
//       if (incoming.position !== out.position || squad.some(p => p.id === incoming.id)) return;
//       const draft = squad.map((p, i) => i === index ? incoming : p);
//       const gain = score(incoming) - score(out);
//       if (gain > .05 && validChipSquad(draft, budget) && (!swap || gain > swap.gain)) swap = { index, player: incoming, gain };
//     }));
//     if (!swap) break;
//     const chosen = swap as { index: number; player: ChipPlayer; gain: number };
//     squad[chosen.index] = chosen.player;
//   }
//   return squad;
// }
//
// export interface ChipAnalysisInput {
//   gameweek: number; squad_ids: number[]; starting_ids: number[]; bench_ids: number[];
//   forecasts: ChipForecast[]; availability: ChipAvailability[];
//   budget: number | null; budget_verified: boolean; free_transfers: number | null;
//   season_end?: number;
//   data_issues?: string[];
// }
//
// export function analyzeChips(input: ChipAnalysisInput): { chips: ChipAnalysisItem[]; recommended_chip: ChipName | null } {
//   const current = input.forecasts.find(f => f.gameweek === input.gameweek);
//   const owned = current?.players.filter(p => input.squad_ids.includes(p.id)) || [];
//   const starting = owned.filter(p => input.starting_ids.includes(p.id));
//   const bench = owned.filter(p => input.bench_ids.includes(p.id));
//   const issues = [...(input.data_issues || [])];
//   if (new Set(input.squad_ids).size !== 15 || owned.length !== 15 || starting.length !== 11 || bench.length !== 4 ||
//     new Set([...input.starting_ids, ...input.bench_ids]).size !== 15) issues.push('A complete 15-player squad, 11 starters and four bench players are required.');
//   if (!current?.players.length) issues.push('No projections are available for the selected gameweek.');
//   const score = (p: ChipPlayer) => reliablePlayer(p) ? p.points : Math.min(p.points, 1);
//   const chips = input.availability.map(availability => {
//     const chip = availability.chip_name;
//     const result: ChipAnalysisItem = {
//       chip_name: chip, availability, recommendation: 'save', analysis: '', reasons: [], warnings: [],
//       expected_gain: null, horizon: 1, gain_label: 'Projected extra points',
//     };
//     if (availability.state !== 'available') return { ...result,
//       recommendation: availability.state === 'unknown' ? 'insufficient_data' as const : 'unavailable' as const,
//       analysis: availability.reason,
//     };
//     if (issues.length) return { ...result, recommendation: 'insufficient_data' as const, analysis: 'Refresh the missing or stale inputs before using this recommendation.', warnings: issues };
//     const nearExpiry = availability.window_end !== null && availability.window_end - input.gameweek <= 1;
//     const lastChance = availability.window_end === input.gameweek;
//     const later = input.forecasts.filter(f => f.gameweek > input.gameweek && f.gameweek <= (availability.window_end ?? input.gameweek));
//     const blankCount = starting.filter(p => p.fixture_count === 0).length;
//     result.blank_players = blankCount;
//     result.double_players = starting.filter(p => p.fixture_count > 1).length;
//     if (chip === 'triple_captain') {
//       const best = bestCaptain(starting);
//       const overall = bestCaptain(current!.players);
//       result.best_candidate = candidate(best);
//       result.best_overall_candidate = candidate(overall);
//       if (!best) return { ...result, recommendation: 'insufficient_data' as const, analysis: 'No starting-XI player meets the minutes, availability, downside and confidence checks.' };
//       result.expected_gain = n(best.points);
//       result.gain_label = 'Extra over normal captaincy';
//       const future = later.map(f => ({ gameweek: f.gameweek, player: bestCaptain(f.players.filter(p => input.squad_ids.includes(p.id))) }))
//         .filter(f => f.player).sort((a, b) => b.player!.points - a.player!.points)[0];
//       result.best_future_gameweek = future?.gameweek ?? null;
//       const betterLater = !!future && future.player!.points > best.points * 1.15;
//       result.recommendation = betterLater ? 'save' : lastChance && best.points > 0 ? 'use' : best.points >= (nearExpiry ? 6 : 9) && (best.floor ?? 0) >= 2 ? 'use' : best.points >= 6 ? 'consider' : 'save';
//       result.analysis = `${best.name} projects ${n(best.points)} base points, ${n(best.points * 3)} with Triple Captain, and ${n(best.points)} extra over normal double captaincy.`;
//       result.reasons.push(`${best.expected_minutes} expected minutes over ${best.fixture_count} fixture(s); model confidence ${best.confidence}/100.`,
//         betterLater ? `A stronger owned candidate is projected in GW${future!.gameweek}; compare before spending the chip.` : 'No stronger opportunity was found within the available forecasts in this chip window.');
//       if (!later.length && !nearExpiry) result.warnings.push('No later forecasts in this chip window are available; timing comparison is incomplete.');
//     } else if (chip === 'bboost') {
//       if (bench.some(p => p.expected_minutes === null || p.confidence === null)) return { ...result, recommendation: 'insufficient_data' as const, analysis: 'Bench minutes and confidence data are incomplete.' };
//       result.bench_points = n(bench.reduce((sum, p) => sum + p.points, 0));
//       const autoSubPoints = n(knownAutoSubPoints(starting, bench));
//       result.expected_gain = n(Math.max(0, result.bench_points - autoSubPoints));
//       result.gain_label = 'Extra bench points after known auto-subs';
//       const ready = bench.filter(p => reliablePlayer(p));
//       result.recommendation = lastChance && ready.length > 0 && result.expected_gain > 0 ? 'use' : ready.length === 4 && result.expected_gain >= (nearExpiry ? 10 : 14) ? 'use' : ready.length >= 3 && result.expected_gain >= 10 ? 'consider' : 'save';
//       result.analysis = `Your actual bench projects ${result.bench_points} points, of which ${autoSubPoints} would already count through known automatic substitutions. Estimated extra: ${result.expected_gain}; ${ready.length}/4 bench players meet the minutes checks.`;
//       result.reasons.push(...bench.map(p => `${p.name}: ${n(p.points)} xPts, ${p.expected_minutes ?? 'unknown'} minutes, ${p.fixture_count} fixture(s).`));
//       result.warnings.push('Known blanks and unavailable starters are accounted for. Unexpected non-appearances and further automatic substitutions can reduce the gain.');
//       const futureBench = later.map(f => {
//         const squad = f.players.filter(p => input.squad_ids.includes(p.id));
//         const xi = chipStartingXI(squad);
//         const subs = squad.filter(p => !xi.some(x => x.id === p.id));
//         return { gameweek: f.gameweek, points: Math.max(0, subs.reduce((sum, p) => sum + p.points, 0) - knownAutoSubPoints(xi, subs)), ready: subs.length === 4 && subs.every(p => reliablePlayer(p)) };
//       }).filter(f => f.ready).sort((a, b) => b.points - a.points)[0];
//       if (futureBench && futureBench.points > result.expected_gain * 1.2) {
//         result.best_future_gameweek = futureBench.gameweek;
//         result.recommendation = 'save';
//         result.reasons.push(`A stronger playing bench is projected in GW${futureBench.gameweek} (${n(futureBench.points)} points).`);
//       }
//     } else {
//       if (input.budget === null || !Number.isFinite(input.budget) || input.budget <= 0 || input.free_transfers === null) return {
//         ...result, recommendation: 'insufficient_data' as const, analysis: 'Verify your transfer budget and free transfers before comparing squad-changing chips.',
//       };
//       const horizon = chip === 'wildcard' ? input.forecasts.filter(f => f.gameweek >= input.gameweek && f.gameweek < input.gameweek + 5) : [current!];
//       result.horizon = horizon.length;
//       result.gain_label = chip === 'wildcard' ? `${horizon.length}-GW gain beyond free transfers` : 'One-GW gain beyond free transfers';
//       const requiredHorizon = Math.min(3, (input.season_end ?? 38) - input.gameweek + 1);
//       if (chip === 'wildcard' && horizon.length < requiredHorizon) return { ...result, recommendation: 'insufficient_data' as const, analysis: 'Wildcard needs at least three gameweeks of fixture-based projections, or all remaining weeks at season end.' };
//       const horizonLookup = horizon.map(f => new Map(f.players.map(p => [p.id, p])));
//       const horizonScores = new Map(current!.players.map(p => [p.id, horizonLookup.reduce((sum, lookup) => {
//         const row = lookup.get(p.id);
//         return sum + (row ? score(row) : 0);
//       }, 0)]));
//       const horizonScore = (p: ChipPlayer) => horizonScores.get(p.id) || 0;
//       const draft = buildChipDraft(current!.players, input.budget, horizonScore);
//       if (!draft.length) return { ...result, recommendation: 'insufficient_data' as const, analysis: 'No complete, budget-feasible 15-player comparison squad could be built.' };
//       const freeBaseline = freeTransferBaseline(owned, current!.players, input.budget, input.free_transfers, horizonScore);
//       const projectedTotal = (ids: number[], f: ChipForecast) => totalXI(chipStartingXI(f.players.filter(p => ids.includes(p.id))));
//       // Credit the no-chip route with another free transfer in each later week, too.
//       let rollingBaseline = freeBaseline;
//       const gain = horizon.reduce((sum, f, index) => {
//         if (index > 0) rollingBaseline = freeTransferBaseline(rollingBaseline, current!.players, input.budget!, 1, horizonScore);
//         return sum + projectedTotal(draft.map(p => p.id), f) - projectedTotal(rollingBaseline.map(p => p.id), f);
//       }, 0);
//       result.expected_gain = n(Math.max(0, gain));
//       result.draft_player_ids = draft.map(p => p.id);
//       const changes = draft.filter(p => !input.squad_ids.includes(p.id)).length;
//       result.changes_needed = changes;
//       if (chip === 'freehit') {
//         const playable = chipStartingXI(freeBaseline).filter(p => reliablePlayer(p)).length;
//         result.recommendation = lastChance && result.expected_gain > 0 ? 'use' : result.expected_gain >= 10 && (playable < 10 || blankCount >= 2 || result.double_players > 0 || nearExpiry) ? 'use' : result.expected_gain >= 6 ? 'consider' : 'save';
//         result.analysis = `A budget-feasible one-week draft projects ${result.expected_gain} extra points after allowing your free transfers. Your baseline has ${playable}/11 reliable starters.`;
//         result.reasons.push(`${blankCount} starting players have a blank; ${result.double_players} have multiple fixtures.`, 'The comparison reverts to your original squad after this gameweek.');
//         const futureOptions = later.map(f => {
//           const futureOwned = f.players.filter(p => input.squad_ids.includes(p.id));
//           const futureDraft = buildChipDraft(f.players, input.budget!, score);
//           const allowance = Math.min(5, input.free_transfers! + f.gameweek - input.gameweek);
//           const futureBaseline = freeTransferBaseline(futureOwned, f.players, input.budget!, allowance, score);
//           return { gameweek: f.gameweek, gain: futureDraft.length ? totalXI(chipStartingXI(futureDraft)) - totalXI(chipStartingXI(futureBaseline)) : 0 };
//         }).sort((a, b) => b.gain - a.gain)[0];
//         if (futureOptions && futureOptions.gain > result.expected_gain * 1.2 + 2) {
//           result.recommendation = 'save';
//           result.best_future_gameweek = futureOptions.gameweek;
//           result.reasons.push(`GW${futureOptions.gameweek} offers a larger estimated Free Hit opportunity (${n(futureOptions.gain)} extra points), assuming the same squad and banked free transfers.`);
//         }
//       } else {
//         const persistentWeaknesses = owned.filter(p => horizon.filter(f => {
//           const row = f.players.find(x => x.id === p.id);
//           return !row || !reliablePlayer(row) || row.points < 3;
//         }).length >= Math.ceil(horizon.length / 2)).length;
//         result.recommendation = lastChance && result.expected_gain > 0 && changes > 0 ? 'use' : changes >= 4 && persistentWeaknesses >= 4 && result.expected_gain >= (nearExpiry ? 10 : 16) ? 'use' : changes >= 4 && result.expected_gain >= 8 ? 'consider' : 'save';
//         result.analysis = `The ${horizon.length}-gameweek comparison projects ${result.expected_gain} extra points beyond using available free transfers, with ${changes} squad changes.`;
//         result.reasons.push(`${persistentWeaknesses} owned players have persistent minutes, availability or low-projection concerns.`, 'The no-chip comparison includes current free transfers and one further free move per later gameweek, with lineups reselected each week.');
//       }
//       if (!input.budget_verified) {
//         result.warnings.push('The public API does not verify every selling price; this draft uses an estimated budget. Confirm selling prices in FPL.');
//         if (result.recommendation === 'use') result.recommendation = 'consider';
//       }
//       result.warnings.push('The comparison draft is a feasible heuristic, not a guaranteed optimal or executable transfer plan.');
//     }
//     if (nearExpiry) result.reasons.push(`This chip expires after GW${availability.window_end}; it cannot be carried into the next window.`);
//     return result;
//   });
//   // Enforce one recommendation to play now, even when multiple chips have attractive scenarios.
//   const preferred = chips.filter(c => c.recommendation === 'use').sort((a, b) => (b.expected_gain || 0) - (a.expected_gain || 0))[0];
//   chips.forEach(chip => {
//     if (preferred && chip !== preferred && chip.recommendation === 'use') {
//       chip.recommendation = 'consider';
//       chip.reasons.push(`Only one chip can be played: compare with ${CHIP_LABELS[preferred.chip_name]} before deciding.`);
//     }
//   });
//   return { chips, recommended_chip: preferred?.chip_name || null };
// }
