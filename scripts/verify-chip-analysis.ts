import assert from 'node:assert/strict';
import { analyzeChips, buildChipDraft, chipStartingXI, chipWindows, resolveChipAvailability, validChipSquad, type ChipAnalysisInput, type ChipName, type ChipPlayer } from '../supabase/functions/_shared/chip-analysis.ts';
import { buildChipContext, deriveFreeTransfers, sellingBudget } from '../supabase/functions/_shared/chip-context.ts';
import { matchesTeamAnalysis, teamAnalysisKey } from '../src/lib/team-analysis.ts';

let checks = 0;
function test(name: string, run: () => void) { run(); checks++; console.log(`PASS ${name}`); }
const windows = chipWindows(null, '2026/27');
const availability = (gameweek = 18, history: Array<{ name: string; event: number }> | null = []) => resolveChipAvailability({ gameweek, windows, history });
const only = (name: ChipName) => availability().map(a => a.chip_name === name ? a : { ...a, state: 'used' as const });
const positions: ChipPlayer['position'][] = ['GKP', 'GKP', ...Array(5).fill('DEF'), ...Array(5).fill('MID'), ...Array(3).fill('FWD')];
const player = (id: number, position: ChipPlayer['position'], points = 4, changes: Partial<ChipPlayer> = {}): ChipPlayer => ({
  id, position, points, name: `Player ${id}`, team: `T${id % 10}`, team_id: id % 10,
  price: 4, floor: 2, ceiling: points + 5, expected_minutes: 90, confidence: 85, fixture_count: 1,
  difficulty: 2, status: 'a', chance: 100, risk: 'low', ...changes,
});
const owned = () => positions.map((pos, i) => player(i + 1, pos));
const outsiders = () => positions.flatMap((pos, i) => [player(i + 101, pos, 8, { team_id: (i + 1) % 10 }), player(i + 201, pos, 7, { team_id: (i + 2) % 10 })]);
const input = (): ChipAnalysisInput => ({
  gameweek: 18, squad_ids: owned().map(p => p.id), starting_ids: [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15], bench_ids: [2, 6, 7, 12],
  forecasts: [18, 19, 20, 21, 22].map(gameweek => ({ gameweek, players: [...owned(), ...outsiders()] })),
  availability: availability(), budget: 100, budget_verified: true, free_transfers: 1,
});
const chip = (data: ChipAnalysisInput, name: ChipName) => analyzeChips(data).chips.find(c => c.chip_name === name)!;

test('first-half usage does not spend second-half chips', () => {
  assert.equal(availability(18, [{ name: 'wildcard', event: 10 }])[0].state, 'used');
  assert.equal(availability(20, [{ name: 'wildcard', event: 10 }])[0].state, 'available');
  assert.equal(availability(18, [{ name: 'wildcard', event: 20 }])[0].state, 'available');
});
test('unknown history and unknown season never imply availability', () => {
  assert.ok(availability(18, null).every(a => a.state === 'unknown'));
  assert.equal(chipWindows(null, '2030/31').length, 0);
  assert.ok(resolveChipAvailability({ gameweek: 18, windows: [], history: [] }).every(a => a.state === 'unknown'));
});
test('live bootstrap metadata overrides fallback dates', () => {
  const live = ['wildcard', 'freehit', 'bboost', '3xc'].map(name => ({ name, start_event: 5, stop_event: 17, number: 1 }));
  assert.equal(chipWindows(live, '2030/31')[0].end, 17);
  assert.ok(resolveChipAvailability({ gameweek: 18, windows: chipWindows(live, '2030/31'), history: [] }).every(a => a.state === 'blocked'));
});
test('opening-week, active-chip, deadline and consecutive-Free-Hit rules', () => {
  assert.equal(availability(1).find(a => a.chip_name === 'freehit')!.state, 'blocked');
  assert.equal(resolveChipAvailability({ gameweek: 16, windows, history: [], entryStartedEvent: 16 })[0].state, 'blocked');
  assert.equal(availability(20, [{ name: 'freehit', event: 19 }])[1].state, 'blocked');
  assert.equal(availability(21, [{ name: 'freehit', event: 19 }])[1].state, 'available');
  const active = resolveChipAvailability({ gameweek: 18, windows, history: [], activeChip: '3xc' });
  assert.equal(active[3].state, 'active'); assert.ok(active.slice(0, 3).every(a => a.state === 'blocked'));
  assert.ok(resolveChipAvailability({ gameweek: 18, windows, history: [], locked: true }).every(a => a.state === 'blocked'));
});
test('Triple Captain uses starters and searches all FPL including owned players', () => {
  const data = input(); data.availability = only('triple_captain');
  data.forecasts.forEach(f => { f.players.find(p => p.id === 8)!.points = 12; });
  data.forecasts[0].players.find(p => p.id === 12)!.points = 20;
  const result = chip(data, 'triple_captain');
  assert.equal(result.best_candidate!.id, 8); assert.equal(result.best_overall_candidate!.id, 12);
  assert.equal(result.expected_gain, 12); assert.equal(result.best_candidate!.captain_total, 36);
  assert.equal(result.best_candidate!.extra_points, 12); assert.equal(result.recommendation, 'use');
  data.forecasts.forEach(f => { f.players.find(p => p.id === 12)!.points = 4; });
  assert.equal(chip(data, 'triple_captain').best_overall_candidate!.id, 8);
});
test('TC excludes injured, suspended, low-minute, low-confidence and high-risk players', () => {
  for (const changes of [{ status: 'i' }, { status: 's' }, { chance: 25 }, { expected_minutes: 30 }, { confidence: 20 }, { risk: 'high' }]) {
    const data = input(); data.availability = only('triple_captain');
    Object.assign(data.forecasts[0].players.find(p => p.id === 8)!, { points: 25 }, changes);
    assert.notEqual(chip(data, 'triple_captain').best_candidate?.id, 8);
  }
});
test('doubles use event-level projection once; better future opportunity changes timing', () => {
  const data = input(); data.availability = only('triple_captain');
  Object.assign(data.forecasts[0].players.find(p => p.id === 8)!, { points: 12, fixture_count: 2, expected_minutes: 170 });
  assert.equal(chip(data, 'triple_captain').expected_gain, 12);
  data.forecasts[1].players.find(p => p.id === 8)!.points = 18;
  assert.equal(chip(data, 'triple_captain').recommendation, 'save');
  data.forecasts[1].players.find(p => p.id === 8)!.points = 4;
  data.forecasts[2].players.find(p => p.id === 8)!.points = 30;
  assert.notEqual(chip(data, 'triple_captain').recommendation, 'save', 'next-half opportunity must not defer an expiring first-half chip');
});
test('Bench Boost uses the real four-player bench and checks minutes', () => {
  const data = input(); data.availability = only('bboost');
  assert.equal(chip(data, 'bboost').bench_points, 16); assert.equal(chip(data, 'bboost').recommendation, 'use');
  Object.assign(data.forecasts[0].players.find(p => p.id === 2)!, { status: 'i', points: 0 });
  assert.notEqual(chip(data, 'bboost').recommendation, 'use');
  data.forecasts[0].players.find(p => p.id === 6)!.expected_minutes = null;
  assert.equal(chip(data, 'bboost').recommendation, 'insufficient_data');
});
test('Bench Boost deducts ordinary automatic substitutions for known blanks', () => {
  const data = input(); data.availability = only('bboost');
  Object.assign(data.forecasts[0].players.find(p => p.id === 1)!, { fixture_count: 0, points: 0 });
  const result = chip(data, 'bboost');
  assert.equal(result.bench_points, 16); assert.equal(result.expected_gain, 12);
});
test('budget-feasible drafts enforce positions, club limits and uniqueness', () => {
  const pool = [...owned(), ...outsiders()];
  const draft = buildChipDraft(pool, 64, p => p.points);
  assert.ok(validChipSquad(draft, 64)); assert.equal(chipStartingXI(draft).length, 11);
  assert.equal(buildChipDraft(pool, 40, p => p.points).length, 0);
});
test('Free Hit responds to blanks and compares against free-transfer repairs', () => {
  const data = input(); data.availability = only('freehit');
  data.forecasts[0].players.filter(p => [3, 4, 5, 8, 9].includes(p.id)).forEach(p => { p.fixture_count = 0; p.points = 0; });
  const result = chip(data, 'freehit');
  assert.equal(result.blank_players, 5); assert.equal(result.recommendation, 'use'); assert.ok(result.expected_gain! > 10);
  data.free_transfers = 5;
  assert.ok(chip(data, 'freehit').expected_gain! <= result.expected_gain!);
  data.budget_verified = false; assert.notEqual(chip(data, 'freehit').recommendation, 'use');
  data.free_transfers = null; assert.equal(chip(data, 'freehit').recommendation, 'insufficient_data');
});
test('Wildcard evaluates persistent problems and distinct future projections', () => {
  const data = input(); data.availability = only('wildcard');
  data.forecasts.forEach(f => f.players.filter(p => p.id <= 15).forEach(p => { p.points = 1; p.status = 'i'; }));
  const result = chip(data, 'wildcard');
  assert.equal(result.recommendation, 'use'); assert.equal(result.horizon, 5); assert.ok(result.changes_needed! >= 4);
  data.forecasts = data.forecasts.slice(0, 1); assert.equal(chip(data, 'wildcard').recommendation, 'insufficient_data');
});
test('all available chips can recommend use; healthy squads can save', () => {
  const data = input(); data.availability = only('wildcard');
  data.forecasts.forEach(f => f.players.forEach(p => { p.points = 4; }));
  assert.equal(chip(data, 'wildcard').recommendation, 'save');
  assert.equal(chip(data, 'freehit').recommendation, 'unavailable');
  assert.ok(analyzeChips(input()).chips.filter(c => c.recommendation === 'use').length <= 1);
});
test('expiry does not advise saving a useful chip beyond its window', () => {
  const data = input(); data.gameweek = 19; data.availability = availability(19).map(a => a.chip_name === 'triple_captain' ? a : { ...a, state: 'used' as const });
  assert.equal(chip(data, 'triple_captain').recommendation, 'use');
  const end = input(); end.gameweek = 38; end.availability = availability(38).map(a => a.chip_name === 'wildcard' ? a : { ...a, state: 'used' as const });
  end.forecasts = [{ gameweek: 38, players: [...owned(), ...outsiders()] }];
  assert.notEqual(chip(end, 'wildcard').recommendation, 'insufficient_data');
});
test('Free Hit can wait for a larger in-window fixture opportunity', () => {
  const data = input(); data.availability = only('freehit');
  data.forecasts[1].players.forEach(p => { if (p.id <= 15) { p.points = 0; p.fixture_count = 0; } else p.points = 15; });
  const result = chip(data, 'freehit');
  assert.equal(result.recommendation, 'save'); assert.equal(result.best_future_gameweek, 19);
});
test('missing squad/projections and stale inputs do not produce confident recommendations', () => {
  const data = input(); data.squad_ids = data.squad_ids.slice(0, 14);
  assert.ok(analyzeChips(data).chips.every(c => c.recommendation === 'insufficient_data'));
  const fresh = input(); fresh.data_issues = ['Fixture snapshot failed'];
  assert.ok(analyzeChips(fresh).chips.every(c => c.recommendation === 'insufficient_data'));
  fresh.data_issues = []; fresh.forecasts = [];
  assert.ok(analyzeChips(fresh).chips.every(c => c.recommendation === 'insufficient_data'));
});
test('banked free transfers derive from spent transfers and chip history', () => {
  const history = { current: [{ event: 2, event_transfers: 0 }, { event: 3, event_transfers: 1 }, { event: 4, event_transfers: 15 }], chips: [{ name: 'wildcard', event: 4 }] };
  assert.equal(deriveFreeTransfers(history, 2, 1, '2026/27'), 1);
  assert.equal(deriveFreeTransfers(history, 4, 1, '2026/27'), 2);
  assert.equal(deriveFreeTransfers(history, 5, 1, '2026/27'), 2);
  assert.equal(deriveFreeTransfers(history, 6, 1, '2026/27'), null);
  assert.equal(deriveFreeTransfers(null, 18, 1, '2026/27'), null);
});
test('selling budget includes half-profit rules and marks estimates', () => {
  const picks = Array.from({ length: 15 }, (_, i) => ({ element: i + 1 }));
  const elements = picks.map(p => ({ id: p.element, now_cost: 52, cost_change_start: 3 }));
  const exact = sellingBudget(picks, elements, [], 2, 1, 18);
  assert.equal(exact.verified, true); assert.equal(exact.values.get(1), 5); assert.equal(exact.budget, 77);
  assert.equal(sellingBudget(picks, elements, null, 2, 1, 18).verified, false);
  assert.equal(sellingBudget(picks, elements, [], 2, 10, 18).verified, false);
});
test('cache rejects wrong team/GW/version, expiry and future timestamps', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  const data = { team: { fpl_team_id: 10 }, requested_gameweek_id: 72, chip_analysis_meta: { version: 'chips-v2', generated_at: new Date(now).toISOString() } } as any;
  assert.equal(matchesTeamAnalysis(data, 10, 72, now), true);
  assert.equal(matchesTeamAnalysis(data, 11, 72, now), false); assert.equal(matchesTeamAnalysis(data, 10, 18, now), false);
  assert.equal(matchesTeamAnalysis(data, 10, 72, now + 300_001), false); assert.equal(matchesTeamAnalysis(data, 10, 72, now - 40_000), false);
  data.chip_analysis_meta.version = 'legacy'; assert.equal(matchesTeamAnalysis(data, 10, 72, now), false);
  assert.notDeepEqual(teamAnalysisKey('A', 10, 72), teamAnalysisKey('B', 10, 72));
});

// Context boundary: request failures must degrade safely without guessing availability.
const failed = await buildChipContext({ supabase: { from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) },
  headers: {}, history: null, transfers: null, entry: {}, picks: { picks: [], entry_history: {} }, picksEvent: 17, targetEvent: 18,
  squadIds: [], startingIds: [], benchIds: [], fetcher: (async () => new Response('', { status: 503 })) as typeof fetch });
assert.ok(failed.chips.every(c => c.recommendation === 'insufficient_data'));
checks++;
console.log(`Chip analysis verification passed (${checks} scenarios).`);
