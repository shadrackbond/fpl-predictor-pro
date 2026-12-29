import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { resolve } from 'node:path';
import { build } from 'esbuild';

let checks = 0;
async function test(name: string, run: () => void | Promise<void>) {
  await run(); checks++; console.log(`PASS ${name}`);
}
const analysis = {
  chips: ['wildcard', 'freehit', 'bboost', 'triple_captain'].map(chip_name => ({
    chip_name, recommendation: 'insufficient_data', expected_gain: null,
    warnings: ['Budget unverified'], reasons: ['Missing history'],
  })),
  availability: [], recommended_chip: null, free_transfers: null,
  meta: { version: 'chips-legacy', target_gameweek: 18, source_picks_gameweek: 17, warnings: ['Using last public squad'] },
};
const toolCode = await build({
  entryPoints: ['src/lib/mcp/tools/run-chip-analysis.ts'], bundle: true,
  write: false, format: 'iife', globalName: 'ChipTool', platform: 'node',
  plugins: [{ name: 'mcp-boundaries', setup(b) {
    b.onResolve({ filter: /^@lovable.dev\/mcp-js$/ }, args => ({ path: args.path, namespace: 'sdk-mock' }));
    b.onLoad({ filter: /.*/, namespace: 'sdk-mock' }, () => ({ contents: 'export const defineTool = tool => tool;' }));
    b.onResolve({ filter: /^@supabase\/supabase-js$/ }, args => ({ path: args.path, namespace: 'supabase-mock' }));
    b.onLoad({ filter: /.*/, namespace: 'supabase-mock' }, () => ({ contents: 'export const createClient = (...args) => globalThis.createClient(...args);' }));
  } }],
});
function tool(options: {
  authenticated?: boolean; userId?: string | null; team?: boolean; teamError?: boolean;
  next?: boolean; current?: boolean; eventError?: boolean; invokeError?: boolean;
  response?: unknown; invalidTeam?: boolean; throws?: boolean;
  chipOnlySupported?: boolean;
} = {}) {
  const filters: Array<[string, unknown]> = [];
  const invocations: Array<{ name: string; options: { body: Record<string, unknown>; timeout: number } }> = [];
  let clientOptions: { global: { headers: { Authorization: string } } };
  let clients = 0;
  const client = {
    from(table: string) {
      const fields: Record<string, unknown> = {};
      return {
        select() { return this; }, order() { return this; }, limit() { return this; },
        eq(key: string, value: unknown) { filters.push([key, value]); fields[key] = value; return this; },
        async maybeSingle() {
          if (table === 'user_teams') return { data: options.team === false ? null : { fpl_team_id: options.invalidTeam ? -1 : 12345 }, error: options.teamError ? new Error('private database error') : null };
          if (options.eventError) return { data: null, error: new Error('private event error') };
          const missing = (fields.is_next && options.next === false) ||
            (fields.is_current && options.current === false) || fields.fpl_id === 99;
          return { data: missing ? null : { id: 318, fpl_id: fields.is_current ? 17 : fields.fpl_id ?? 18 }, error: null };
        },
      };
    },
    functions: { async invoke(name: string, invokeOptions: typeof invocations[number]['options'] & { method?: string }) {
      if (invokeOptions.method === 'GET') return {
        data: options.chipOnlySupported === false ? null : { capabilities: { chip_only: true } }, error: null,
      };
      invocations.push({ name, options: invokeOptions });
      if (options.throws) throw new Error('private exception');
      return { data: options.response ?? analysis, error: options.invokeError ? new Error('private token/provider error') : null };
    } },
  };
  const sandbox = {
    Deno: { env: { get: (key: string) => ({ SUPABASE_URL: 'https://example.test', SUPABASE_PUBLISHABLE_KEY: 'public-test-key' }[key]) } },
    createClient: (_url: string, _key: string, opts: typeof clientOptions) => { clients++; clientOptions = opts; return client; },
    ChipTool: undefined as unknown as { default: {
      name: string; annotations: { readOnlyHint: boolean }; inputSchema: { gameweek: { safeParse: (n: unknown) => { success: boolean } } };
      handler: (input: { gameweek?: number }, ctx: unknown) => Promise<{ content: Array<{ text: string }>; structuredContent?: typeof analysis; isError?: boolean }>;
    } },
  };
  runInNewContext(toolCode.outputFiles[0].text, sandbox);
  const ctx = {
    isAuthenticated: () => options.authenticated !== false,
    getUserId: () => options.userId === null ? undefined : options.userId ?? 'user-a',
    getToken: () => 'caller-test-token',
  };
  return { definition: sandbox.ChipTool.default, invoke: (input = {}) => sandbox.ChipTool.default.handler(input, ctx), filters, invocations,
    clientOptions: () => clientOptions, clients: () => clients };
}
await test('tool requires verified authentication and a user identity before any IO', async () => {
  for (const options of [{ authenticated: false }, { userId: null }]) {
    const api = tool(options); assert.equal((await api.invoke()).isError, true); assert.equal(api.clients(), 0);
  }
});
await test('tool resolves next official event to internal ID and forwards only caller credentials', async () => {
  const api = tool(); const result = await api.invoke();
  assert.equal(api.definition.name, 'run_chip_analysis'); assert.equal(api.definition.annotations.readOnlyHint, true);
  assert.equal(api.clientOptions().global.headers.Authorization, 'Bearer caller-test-token');
  assert.ok(api.filters.some(([key, value]) => key === 'user_id' && value === 'user-a'));
  assert.ok(api.filters.some(([key]) => key === 'is_next'));
  assert.equal(api.invocations[0].name, 'analyze-user-team');
  assert.deepEqual(JSON.parse(JSON.stringify(api.invocations[0].options.body)), {
    fpl_team_id: 12345, gameweek_id: 318, refresh_only: true, chip_only: true,
  });
  assert.equal(result.structuredContent!.meta.target_gameweek, 18);
  assert.deepEqual(JSON.parse(result.content[0].text), analysis);
});
await test('explicit official gameweek is mapped, never used directly as an internal ID', async () => {
  const api = tool(); await api.invoke({ gameweek: 18 });
  assert.ok(api.filters.some(([key, value]) => key === 'fpl_id' && value === 18));
  assert.ok(!api.filters.some(([key]) => key === 'is_next'));
  assert.equal(api.invocations[0].options.body.gameweek_id, 318);
  for (const value of [0, -1, 1.5, 101, '18']) assert.equal(api.definition.inputSchema.gameweek.safeParse(value).success, false);
});
await test('missing next event falls back to current, while unresolved events never invoke analysis', async () => {
  const api = tool({ next: false, response: { ...analysis, meta: { ...analysis.meta, target_gameweek: 17 } } });
  assert.equal((await api.invoke()).isError, undefined);
  assert.ok(api.filters.some(([key]) => key === 'is_current'));
  const missing = tool({ next: false, current: false });
  assert.equal((await missing.invoke()).isError, true); assert.equal(missing.invocations.length, 0);
  const explicit = tool(); assert.equal((await explicit.invoke({ gameweek: 99 })).isError, true); assert.equal(explicit.invocations.length, 0);
});
await test('no imported team, invalid IDs and database failures stop before analysis', async () => {
  for (const options of [{ team: false }, { teamError: true }, { invalidTeam: true }, { eventError: true }]) {
    const api = tool(options); const result = await api.invoke();
    assert.equal(result.isError, true); assert.equal(api.invocations.length, 0);
    assert.ok(!JSON.stringify(result).includes('private'));
  }
});
await test('an older app deployment is detected without submitting a potentially mutating POST', async () => {
  const api = tool({ chipOnlySupported: false });
  assert.equal((await api.invoke()).isError, true); assert.equal(api.invocations.length, 0);
});
await test('remote failures, nonpublic picks, stale deployment and wrong event produce honest errors', async () => {
  for (const options of [
    { invokeError: true }, { throws: true }, { response: { error: 'private response' } },
    { response: { code: 'PICKS_NOT_PUBLIC', error: 'private response' } },
    { response: { team: { user_id: 'private account' }, chip_analysis: analysis.chips } },
    { response: { ...analysis, meta: { target_gameweek: 17 } } },
    { response: { ...analysis, meta: { ...analysis.meta, version: 'chips-v2' } } },
  ]) {
    const result = await tool(options).invoke(); assert.equal(result.isError, true);
    assert.ok(!JSON.stringify(result).includes('private')); assert.ok(!JSON.stringify(result).includes('caller-test-token'));
  }
});
await test('insufficient-data results retain warnings and exclude unrelated account records', async () => {
  const result = await tool({ response: { ...analysis, team: { user_id: 'private account' }, transfers: [] } }).invoke();
  assert.equal(result.isError, undefined); assert.equal(result.structuredContent!.chips[0].recommendation, 'insufficient_data');
  assert.ok(JSON.stringify(result).includes('Budget unverified')); assert.ok(!JSON.stringify(result).includes('private account'));
});

// Execute the real app handler and restored legacy chip rules, mocking only runtime and remote services.
const edgeCode = await build({
  entryPoints: ['supabase/functions/analyze-user-team/index.ts'], bundle: true, write: false,
  format: 'iife', platform: 'browser',
  plugins: [{ name: 'edge-boundaries', setup(b) {
    b.onResolve({ filter: /^https:\/\/deno.land\/x\/zod/ }, () => ({ path: resolve('node_modules/zod/index.js') }));
    b.onResolve({ filter: /^https:/ }, args => ({ path: args.path, namespace: 'edge-mock' }));
    b.onLoad({ filter: /.*/, namespace: 'edge-mock' }, args => ({ contents: args.path.includes('std@')
      ? 'export const serve = handler => { globalThis.handler = handler; };'
      : 'export const createClient = () => globalThis.client;' }));
  } }],
});
function edge(options: { authenticated?: boolean; imported?: boolean; eventMissing?: boolean } = {}) {
  const writes: string[] = [];
  const filters: Array<[string, string, unknown]> = [];
  const fetches: string[] = [];
  const chipRows: Array<Record<string, unknown>> = [];
  const picks = Array.from({ length: 15 }, (_, i) => ({ element: i + 101, position: i + 1, is_captain: i === 0, is_vice_captain: i === 1 }));
  const client = {
    auth: { getUser: async () => ({ data: { user: options.authenticated === false ? null : { id: 'user-a' } } }) },
    from(table: string) {
      return {
        select() { return this; }, eq(key: string, value: unknown) { filters.push([table, key, value]); return this; },
        order() { return this; }, limit() { return this; }, in() { return this; },
        update() { writes.push(`update ${table}`); return this; },
        insert() { writes.push(`insert ${table}`); return this; },
        upsert(rows: Array<Record<string, unknown>>) { writes.push(`upsert ${table}`); if (table === 'chip_analysis') chipRows.push(...rows); return this; },
        delete() { writes.push(`delete ${table}`); return this; },
        async single() { return { data: options.eventMissing ? null : { fpl_id: 18 }, error: null }; },
        async maybeSingle() { return { data: options.imported === false ? null : { id: 7, chips_available: [] }, error: null }; },
        then(done: (value: unknown) => unknown) {
          const data = table === 'player_predictions'
            ? picks.map((p, i) => ({ player_id: i + 1, predicted_points: i === 0 ? 11 : 4, player: { web_name: `Player ${i + 1}`, position: 'MID', price: 5 } }))
            : picks.map((p, i) => ({ id: i + 1, fpl_id: p.element }));
          return Promise.resolve({ data, error: null }).then(done);
        },
      };
    },
  };
  const sandbox = {
    Request, Response, console: { log() {}, error() {}, warn() {} }, client,
    Deno: { env: { get: (name: string) => ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].includes(name) ? 'test-only' : undefined } },
    fetch: async (url: string) => {
      fetches.push(url);
      if (url.endsWith('/history/')) return Response.json({ current: [], chips: [] });
      if (url.endsWith('/transfers/')) return Response.json([]);
      if (url.includes('/event/')) return Response.json({ picks, active_chip: null, entry_history: { bank: 10 } });
      return Response.json({ name: 'Test XI', current_event: 17, started_event: 1 });
    },
    handler: undefined as unknown as (request: Request) => Promise<Response>,
  };
  runInNewContext(edgeCode.outputFiles[0].text, sandbox);
  return { capabilities: () => sandbox.handler(new Request('https://example.test')),
    invoke: (body: unknown, token = true) => sandbox.handler(new Request('https://example.test', {
    method: 'POST', headers: token ? { Authorization: 'Bearer test-caller' } : {}, body: JSON.stringify(body),
  })), writes, filters, fetches, chipRows };
}
await test('bodyless capability probe exposes only supported modes and performs no IO', async () => {
  const api = edge(); const response = await api.capabilities();
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { capabilities: { chip_only: true } });
  assert.equal(api.fetches.length, 0); assert.equal(api.writes.length, 0);
});
await test('chip-only endpoint runs restored legacy rules with mapped picks and performs zero writes', async () => {
  const api = edge();
  const response = await api.invoke({ fpl_team_id: 12345, gameweek_id: 318, chip_only: true, refresh_only: true });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.meta.version, 'chips-legacy'); assert.equal(result.meta.target_gameweek, 18);
  assert.equal(result.chips.length, 4); assert.equal(result.chips[3].best_candidate, 'Player 1');
  assert.equal(result.chips[3].success_percentage, 65); assert.equal(result.chips[3].recommendation, 'use');
  assert.ok(result.chips.every((chip: Record<string, unknown>) => !('expected_gain' in chip)));
  assert.equal(api.writes.length, 0); assert.ok(api.fetches.every(url => !url.includes('bootstrap') && !url.includes('/fixtures/')));
  assert.ok(api.filters.some(([table, key, value]) => table === 'user_teams' && key === 'user_id' && value === 'user-a'));
  assert.ok(api.filters.some(([table, key, value]) => table === 'user_teams' && key === 'fpl_team_id' && value === 12345));
});
await test('chip-only cannot analyze an unimported team even when refresh_only is omitted', async () => {
  const api = edge({ imported: false });
  assert.equal((await api.invoke({ fpl_team_id: 12345, gameweek_id: 318, chip_only: true })).status, 409);
  assert.equal(api.writes.length, 0);
});
await test('chip-only endpoint never falls back to GW1 if event mapping disappears', async () => {
  const api = edge({ eventMissing: true });
  assert.equal((await api.invoke({ fpl_team_id: 12345, gameweek_id: 318, chip_only: true })).status, 409);
  assert.ok(api.fetches.every(url => !url.includes('/event/')));
});
await test('chip-only endpoint rejects unauthenticated and malformed calls before FPL fetches', async () => {
  for (const api of [edge({ authenticated: false }), edge()]) {
    assert.equal((await api.invoke({ fpl_team_id: 12345, chip_only: true }, false)).status, 401);
    assert.equal(api.fetches.length, 0); assert.equal(api.writes.length, 0);
  }
  const api = edge();
  assert.equal((await api.invoke({ fpl_team_id: 12345, chip_only: 'true' })).status, 400);
  assert.equal(api.fetches.length, 0);
});
await test('normal app analysis still takes the existing save path', async () => {
  const api = edge();
  const response = await api.invoke({ fpl_team_id: 12345, gameweek_id: 318, refresh_only: true });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.chip_analysis_meta.version, 'chips-legacy');
  assert.equal(result.chip_analysis[3].success_percentage, 65);
  assert.ok(api.writes.includes('update user_teams')); assert.ok(api.writes.includes('upsert chip_analysis'));
  assert.equal(api.chipRows[3].success_percentage, 65);
  assert.equal(api.chipRows[3].expected_gain, null); assert.equal(api.chipRows[3].analysis_version, 'chips-legacy');
});
console.log(`${checks} MCP chip-analysis checks passed.`);
