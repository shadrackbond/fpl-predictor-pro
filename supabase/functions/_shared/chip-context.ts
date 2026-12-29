/* eslint-disable @typescript-eslint/no-explicit-any */
import { analyzeLegacyChips, legacyChipsAvailable, CHIP_ANALYSIS_VERSION, CHIP_NAMES, type ChipAnalysisMeta } from './chip-analysis.ts';

// Compatibility envelope for the scoped app cache and the read-only MCP tool.
// Only the pre-PR #2 rules run; there are no official-snapshot projection/LLM calls.
export function buildChipContext(input: {
  history: any; picks: any; targetEvent: number; picksEvent: number;
  squadIds: number[]; predictions: any[]; savedChips?: string[] | null;
}) {
  const available = legacyChipsAvailable(input.history, input.savedChips);
  const owned = input.predictions.filter(p => input.squadIds.includes(p.player_id));
  const others = input.predictions.filter(p => !input.squadIds.includes(p.player_id));
  const chips = analyzeLegacyChips(owned, others, available);
  // MCP retains an entry for each chip, including chips excluded by the old rules.
  const allChips = CHIP_NAMES.map(chip_name => chips.find(chip => chip.chip_name === chip_name) ?? {
    chip_name, recommendation: 'unavailable', success_percentage: 0,
    analysis: 'This chip has already been used this season.',
  });
  const meta: ChipAnalysisMeta = {
    version: CHIP_ANALYSIS_VERSION, generated_at: new Date().toISOString(),
    target_gameweek: input.targetEvent, source_picks_gameweek: input.picksEvent,
    warnings: ['Legacy heuristic ratings are fixed rules, not calibrated probabilities or expected gains.'],
  };
  return {
    chips: allChips,
    availability: CHIP_NAMES.map(chip_name => ({ chip_name, state: available.includes(chip_name) ? 'available' : 'used' })),
    recommended_chip: chips.filter(chip => chip.recommendation === 'use')
      .sort((a, b) => b.success_percentage - a.success_percentage)[0]?.chip_name ?? null,
    // Restored legacy allowance calculation, including its original fallback.
    free_transfers: input.picks?.entry_history?.event_transfers || 1,
    meta,
  };
}


// Disabled December 29, 2026: PR #2 chip-analysis overhaul.
// Preserved as comments so it can be reviewed or restored without executing.
// /* eslint-disable @typescript-eslint/no-explicit-any */
// import { analyzeChips, chipWindows, resolveChipAvailability, CHIP_ANALYSIS_VERSION, type ChipForecast, type ChipPlayer } from './chip-analysis.ts';
// import { projectPlayer, MODEL_VERSION, type ProjectionFixture, type ProjectionPlayer } from './prediction-engine.ts';
//
// /** Derive the banked allowance, never confuse event_transfers (spent) with free transfers. */
// export function deriveFreeTransfers(history: any, target: number, started: number, season: string): number | null {
//   if (!Array.isArray(history?.current) || target <= started) return null;
//   let allowance = 1;
//   for (let event = started + 1; event < target; event++) {
//     if (season === '2025/26' && event === 16) allowance = 5;
//     const row = history.current.find((r: any) => r.event === event);
//     if (!row || !Number.isInteger(row.event_transfers) || row.event_transfers < 0) return null;
//     const transferChip = (history.chips || []).some((c: any) => c.event === event && ['wildcard', 'freehit'].includes(c.name));
//     if (!transferChip) allowance = Math.min(5, Math.max(0, allowance - row.event_transfers) + 1);
//   }
//   if (season === '2025/26' && target === 16) allowance = 5;
//   return allowance;
// }
//
// export function sellingBudget(picks: any[], elements: any[], transfers: any[] | null, bank: number, started: number, picksEvent: number) {
//   let verified = Number.isFinite(bank) && bank >= 0 && picks.length === 15;
//   let budget = Number.isFinite(bank) ? bank : 0;
//   const values = new Map<number, number>();
//   for (const pick of picks) {
//     const live = elements.find((p: any) => p.id === pick.element);
//     if (!live || !Number.isFinite(live.now_cost)) { verified = false; continue; }
//     let selling = pick.selling_price;
//     if (!Number.isFinite(selling)) {
//       const bought = transfers?.filter((t: any) => t.element_in === pick.element && t.event <= picksEvent).sort((a: any, b: any) => String(b.time).localeCompare(String(a.time)))[0];
//       const purchase = bought?.element_in_cost ?? (transfers !== null && started === 1 && Number.isFinite(live.cost_change_start) ? live.now_cost - live.cost_change_start : null);
//       if (purchase !== null && Number.isFinite(purchase)) selling = live.now_cost <= purchase ? live.now_cost : purchase + Math.floor((live.now_cost - purchase) / 2);
//       else { selling = live.now_cost; verified = false; }
//     }
//     if (selling < 0 || selling > live.now_cost) { verified = false; selling = live.now_cost; }
//     values.set(pick.element, selling / 10);
//     budget += selling / 10;
//   }
//   return { budget: Math.round(budget * 10) / 10, verified, values };
// }
//
// async function publicJson(url: string, headers: Record<string, string>, requestFetch: typeof fetch) {
//   try {
//     const response = await requestFetch(url, { headers, signal: AbortSignal.timeout(12000) });
//     return response.ok ? await response.json() : null;
//   } catch { return null; }
// }
//
// /** Build fresh chip-only forecasts from one official snapshot using the existing ensemble engine. */
// export async function buildChipContext(input: {
//   supabase: any; headers: Record<string, string>; history: any; transfers: any[] | null;
//   entry: any; picks: any; picksEvent: number; targetEvent: number;
//   squadIds: number[]; startingIds: number[]; benchIds: number[];
//   fetcher?: typeof fetch; now?: Date;
// }) {
//   const now = input.now || new Date();
//   const generatedAt = now.toISOString();
//   const warnings: string[] = [];
//   const [bootstrap, fixtures, stored] = await Promise.all([
//     publicJson('https://fantasy.premierleague.com/api/bootstrap-static/', input.headers, input.fetcher || fetch),
//     publicJson('https://fantasy.premierleague.com/api/fixtures/', input.headers, input.fetcher || fetch),
//     input.supabase.from('players').select('id, fpl_id').in('fpl_id', (input.picks.picks || []).map((p: any) => p.element)),
//   ]);
//   const target = bootstrap?.events?.find((e: any) => e.id === input.targetEvent);
//   const first = bootstrap?.events?.find((e: any) => e.id === 1);
//   const year = first?.deadline_time ? new Date(first.deadline_time).getUTCFullYear() : null;
//   const season = year ? `${year}/${String((year + 1) % 100).padStart(2, '0')}` : 'Unknown';
//   const started = Number(input.entry.started_event) || 1;
//   const activeChip = input.picksEvent === input.targetEvent ? input.picks.active_chip : null;
//   const availability = resolveChipAvailability({
//     gameweek: input.targetEvent, windows: chipWindows(bootstrap?.chips || null, season),
//     history: Array.isArray(input.history?.chips) ? input.history.chips : null,
//     activeChip, entryStartedEvent: started,
//     locked: !!target?.deadline_time && new Date(target.deadline_time).getTime() <= now.getTime(),
//   });
//   const issues: string[] = [];
//   if (!bootstrap?.elements?.length || !target || !Array.isArray(fixtures) || !fixtures.length || stored.error) issues.push('Fresh official player, fixture or gameweek data could not be loaded.');
//   if (input.picks.active_chip === 'freehit' && input.picksEvent < input.targetEvent) issues.push('The last public squad was a Free Hit squad and will revert. Refresh after the original squad becomes public.');
//   const idByFpl = new Map<number, number>((stored.data || []).map((p: any) => [p.fpl_id, p.id]));
//   const teamByFpl = new Map<number, any>((bootstrap?.teams || []).map((t: any) => [t.id, t]));
//   const priceContext = sellingBudget(input.picks.picks || [], bootstrap?.elements || [], input.transfers,
//     Number(input.picks.entry_history?.bank) / 10, started, input.picksEvent);
//   const freeTransfers = deriveFreeTransfers(input.history, input.targetEvent, started, season);
//   if (input.picksEvent !== input.targetEvent) warnings.push(`Using your last public squad from GW${input.picksEvent} for GW${input.targetEvent}. Confirm any later transfers and lineup changes in FPL.`);
//   if (!input.history) warnings.push('Chip-use and transfer history is unavailable; availability is unverified.');
//   const positions: Record<number, ChipPlayer['position']> = { 1: 'GKP', 2: 'DEF', 3: 'MID', 4: 'FWD' };
//   const forecasts: ChipForecast[] = [];
//   const events = (bootstrap?.events || []).filter((e: any) => e.id >= input.targetEvent && e.id < input.targetEvent + 5);
//   for (const event of events) {
//     const eventFixtures = (Array.isArray(fixtures) ? fixtures : []).filter((f: any) => f.event === event.id);
//     // Do not interpret an entirely missing gameweek schedule as 20 clubs blanking.
//     if (!eventFixtures.length) { warnings.push(`GW${event.id} has no confirmed fixture schedule; omitted from timing comparisons.`); continue; }
//     const players: ChipPlayer[] = [];
//     for (const live of bootstrap.elements) {
//       const team = teamByFpl.get(live.team);
//       if (!team || !positions[live.element_type]) continue;
//       const playerFixtures: ProjectionFixture[] = eventFixtures.filter((f: any) => f.team_h === live.team || f.team_a === live.team).map((f: any) => {
//         const home = f.team_h === live.team;
//         const opponent = teamByFpl.get(home ? f.team_a : f.team_h);
//         return { opponent: opponent?.short_name || 'TBD', difficulty: home ? f.team_h_difficulty : f.team_a_difficulty, isHome: home,
//           opponentAttack: (home ? opponent?.strength_attack_away : opponent?.strength_attack_home) || 1100,
//           opponentDefence: (home ? opponent?.strength_defence_away : opponent?.strength_defence_home) || 1100 };
//       });
//       const id = idByFpl.get(live.id) ?? -live.id; // Include new signings in all-FPL comparisons before DB sync.
//       const numeric = (value: any) => Number.isFinite(Number(value)) ? Number(value) : 0;
//       const projectionPlayer: ProjectionPlayer = {
//         ...live, id, web_name: live.web_name, team_id: live.team, position: positions[live.element_type],
//         price: live.now_cost / 10, form: numeric(live.form), points_per_game: numeric(live.points_per_game),
//         expected_goals: numeric(live.expected_goals), expected_assists: numeric(live.expected_assists),
//         expected_goals_per_90: numeric(live.expected_goals_per_90), expected_assists_per_90: numeric(live.expected_assists_per_90),
//         expected_goal_involvements_per_90: numeric(live.expected_goal_involvements_per_90),
//         ep_next: event.is_next ? numeric(live.ep_next) : null,
//         corners_order: live.corners_and_indirect_freekicks_order, teams: { ...team },
//       };
//       // Future gameweeks get their own fixture projection; never multiply a single-GW estimate.
//       const projection = projectPlayer(projectionPlayer, playerFixtures, Math.max(1, (bootstrap.events.find((e: any) => e.is_current)?.id || input.targetEvent) - 1));
//       players.push({ id, name: live.web_name, team: team.short_name, team_id: live.team, position: positions[live.element_type],
//         price: input.squadIds.includes(id) ? priceContext.values.get(live.id) ?? live.now_cost / 10 : live.now_cost / 10,
//         points: projection.predicted_points, floor: projection.predicted_floor, ceiling: projection.predicted_ceiling,
//         expected_minutes: projection.expected_minutes, confidence: projection.confidence,
//         fixture_count: playerFixtures.length, difficulty: projection.fixture_difficulty,
//         status: live.status || null, chance: typeof live.chance_of_playing_next_round === 'number' ? live.chance_of_playing_next_round : null,
//         risk: projection.risk_level });
//     }
//     forecasts.push({ gameweek: event.id, players });
//   }
//   const result = analyzeChips({ gameweek: input.targetEvent, squad_ids: input.squadIds, starting_ids: input.startingIds, bench_ids: input.benchIds,
//     forecasts, availability, budget: priceContext.budget, budget_verified: priceContext.verified, free_transfers: freeTransfers,
//     data_issues: issues, season_end: Math.max(0, ...(bootstrap?.events || []).map((e: any) => e.id)) });
//   return { ...result, availability, free_transfers: freeTransfers,
//     meta: { version: CHIP_ANALYSIS_VERSION, generated_at: generatedAt, target_gameweek: input.targetEvent,
//       source_picks_gameweek: input.picksEvent, prediction_updated_at: bootstrap ? generatedAt : null,
//       player_synced_at: bootstrap ? generatedAt : null, deadline_time: target?.deadline_time || null,
//       forecast_gameweeks: forecasts.map(f => f.gameweek), warnings: [...warnings, ...issues], recommended_chip: result.recommended_chip,
//       projection_source: `${MODEL_VERSION}: on-demand official snapshot, default ensemble weights`, season },
//   };
// }
