import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { FunctionsClient } from '@supabase/functions-js';
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { resolveAssistantReply } from '../src/lib/assistant-response.ts';
import { AssistantProviderError, fallbackAssistantResponse } from '../supabase/functions/_shared/assistant-response.ts';
import { createAssistantRouter, getAssistantCompletion } from '../supabase/functions/_shared/assistant-provider.ts';
import { selectAssistantPlayers } from '../supabase/functions/_shared/assistant-context.ts';

let checks = 0;
async function test(name: string, run: () => void | Promise<void>) {
  await run(); checks++; console.log(`PASS ${name}`);
}
const context = { question: 'Who should I captain?', teamData: { team_name: 'Test XI', free_transfers: 0, bank: 0 } };
const completion = (fetcher: typeof fetch, timeoutMs = 100) => getAssistantCompletion({
  apiKey: 'test-only', model: 'test-model', messages: [{ role: 'user', content: context.question }], fetcher, timeoutMs,
});

await test('actual Supabase invoke preserves a legacy 402 and supplies honest basic advice', async () => {
  let calls = 0;
  const client = new FunctionsClient('https://example.test/functions/v1', {
    customFetch: async () => {
      calls++;
      return new Response(JSON.stringify({ response: 'AI credits have been exhausted. Please try again later.' }), {
        status: 402, headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  const result = await client.invoke('ai-fpl-assistant', { body: { question: context.question } });
  assert.ok(result.error instanceof FunctionsHttpError);
  const reply = await resolveAssistantReply(result, context);
  assert.equal(reply.mode, 'basic');
  assert.match(reply.notice!, /run out of credits/);
  assert.match(reply.notice!, /app owner/);
  assert.match(reply.content, /starting XI/);
  assert.match(reply.content, /rule-based/);
  assert.match(reply.content, /0 free transfer/);
  assert.equal(calls, 1, 'no automatic paid retries');
});
await test('429 without JSON still explains rate limiting', async () => {
  const reply = await resolveAssistantReply({ data: null, error: new FunctionsHttpError(new Response('busy', { status: 429 })) }, context);
  assert.equal(reply.mode, 'basic');
  assert.match(reply.notice!, /rate limited/);
});
await test('new degraded response displays its reason and keeps basic advice', async () => {
  const reply = await resolveAssistantReply({ error: null, data: { response: 'Basic captain guidance', degraded: true, code: 'credits_exhausted' } }, context);
  assert.equal(reply.mode, 'basic');
  assert.equal(reply.content, 'Basic captain guidance');
  assert.match(reply.notice!, /credits/);
});
await test('successful AI reply is not labelled basic', async () => {
  assert.deepEqual(await resolveAssistantReply({ error: null, data: { response: 'Captain advice' } }, context), { mode: 'ai', content: 'Captain advice' });
});
await test('malformed success cannot silently become an AI answer', async () => {
  for (const data of [null, {}, { response: [] }, { response: ' ' }]) {
    assert.equal((await resolveAssistantReply({ data, error: null }, context)).mode, 'error');
  }
});
await test('session, missing deployment and network errors have distinct messages', async () => {
  for (const [status, expected] of [[401, /Sign in/], [404, /not deployed/], [400, /shorter/]] as const) {
    const reply = await resolveAssistantReply({ data: null, error: new FunctionsHttpError(new Response(null, { status })) }, context);
    assert.equal(reply.mode, 'error'); assert.match(reply.content, expected);
  }
  assert.match((await resolveAssistantReply({ data: null, error: new FunctionsFetchError(new Error('offline')) }, context)).content, /connection/);
});
await test('provider failure statuses map to safe codes without retries', async () => {
  for (const [status, code] of [[402, 'credits_exhausted'], [429, 'rate_limited'], [401, 'provider_auth_error'], [503, 'provider_unavailable']] as const) {
    let calls = 0;
    await assert.rejects(completion(async () => {
      calls++; return new Response('private upstream details', { status });
    }), (error: unknown) => error instanceof AssistantProviderError && error.code === code && !error.message.includes('private'));
    assert.equal(calls, 1);
  }
});
await test('provider reply is validated and output is bounded', async () => {
  const result = await completion(async (_url, options) => {
    assert.equal(JSON.parse(options!.body as string).max_tokens, 2048);
    return Response.json({ choices: [{ message: { content: ' Answer ' } }] });
  });
  assert.equal(result, 'Answer');
  for (const body of ['not json', '{}', '{"choices":[{"message":{"content":[]}}]}']) {
    await assert.rejects(completion(async () => new Response(body)), (e: unknown) => e instanceof AssistantProviderError && e.code === 'invalid_response');
  }
});
await test('provider timeout aborts the single in-flight request', async () => {
  await assert.rejects(completion(async (_url, options) => new Promise<Response>((_resolve, reject) => {
    options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), 5), (e: unknown) => e instanceof AssistantProviderError && e.code === 'provider_timeout');
});
await test('basic mode never pretends to compare named players', () => {
  assert.match(fallbackAssistantResponse('Saka or Palmer?', null), /cannot answer detailed player comparisons/);
});

const chat = [{ role: 'system', content: 'Use supplied FPL facts only.' }, { role: 'user', content: 'Captain?' }];
const routerOptions = { lovableApiKey: 'lovable-test-key', geminiApiKey: 'gemini-test-key', messages: chat };
const geminiAnswer = () => Response.json({ candidates: [{ content: { parts: [{ text: 'Gemini captain advice' }] }, finishReason: 'STOP' }] });
await test('native Gemini adapter preserves instructions/history and never exposes thought parts', async () => {
  const answer = await getAssistantCompletion({ provider: 'gemini', apiKey: 'gemini-test-key', model: 'gemini-3.5-flash-lite', messages: [
    chat[0], { role: 'user', content: 'First question' }, { role: 'user', content: 'More details' },
    { role: 'assistant', content: 'Earlier reply' }, chat[1],
  ], fetcher: async (url, options) => {
    assert.equal(String(url), 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    assert.ok(!String(url).includes('gemini-test-key'));
    const headers = new Headers(options!.headers);
    assert.equal(headers.get('x-goog-api-key'), 'gemini-test-key');
    assert.equal(headers.get('Authorization'), null);
    const body = JSON.parse(options!.body as string);
    assert.equal(body.systemInstruction.parts[0].text, chat[0].content);
    assert.deepEqual(body.contents.map((m: { role: string }) => m.role), ['user', 'model', 'user']);
    assert.equal(body.contents[0].parts.length, 2);
    assert.equal(body.generationConfig.maxOutputTokens, 2048);
    return Response.json({ candidates: [{ content: { parts: [{ thought: true, text: 'private thought' }, { text: 'Public answer' }] } }] });
  } });
  assert.equal(answer, 'Public answer');
});
await test('successful primary does not consume Gemini quota', async () => {
  let calls = 0;
  const router = createAssistantRouter({ fetcher: async url => {
    calls++; assert.match(String(url), /lovable/); return Response.json({ choices: [{ message: { content: 'Primary answer' } }] });
  } });
  assert.equal((await router(routerOptions)).fallback_used, false);
  assert.equal(calls, 1);
});
await test('credit exhaustion switches once to Gemini and skips exhausted primary during cooldown', async () => {
  const calls: string[] = [];
  let time = 0;
  const router = createAssistantRouter({ now: () => time, fetcher: async (url, options) => {
    calls.push(String(url));
    if (String(url).includes('lovable')) {
      assert.equal(new Headers(options!.headers).get('Authorization'), 'Bearer lovable-test-key');
      return new Response('private billing details', { status: 402 });
    }
    assert.equal(new Headers(options!.headers).get('x-goog-api-key'), 'gemini-test-key');
    return geminiAnswer();
  } });
  const reply = await router(routerOptions);
  assert.equal(reply.content, 'Gemini captain advice'); assert.equal(reply.provider, 'gemini'); assert.equal(reply.fallback_used, true);
  await router(routerOptions);
  assert.equal(calls.length, 3); assert.match(calls[2], /googleapis/);
  time = 900_001;
  await router(routerOptions);
  assert.equal(calls.length, 5); assert.match(calls[3], /lovable/);
});
await test('rate-limit Retry-After is respected before probing primary again', async () => {
  let time = 0;
  let primaryCalls = 0;
  const router = createAssistantRouter({ now: () => time, fetcher: async url => {
    if (String(url).includes('lovable')) { primaryCalls++; return new Response(null, { status: 429, headers: { 'Retry-After': '120' } }); }
    return geminiAnswer();
  } });
  await router(routerOptions); time = 60_000; await router(routerOptions); assert.equal(primaryCalls, 1);
  time = 120_001; await router(routerOptions); assert.equal(primaryCalls, 2);
});
await test('Gemini works alone and can also be explicitly preferred', async () => {
  let calls = 0;
  const router = createAssistantRouter({ fetcher: async url => { calls++; assert.match(String(url), /googleapis/); return geminiAnswer(); } });
  assert.equal((await router({ messages: chat, geminiApiKey: 'gemini-test-key' })).provider, 'gemini');
  assert.equal((await router({ ...routerOptions, primaryProvider: 'gemini' })).fallback_used, false);
  assert.equal(calls, 2);
});
await test('both providers unavailable stop after two calls and report last actionable failure', async () => {
  let calls = 0;
  const router = createAssistantRouter({ fetcher: async url => { calls++; return new Response(null, { status: String(url).includes('lovable') ? 402 : 429 }); } });
  await assert.rejects(router(routerOptions), (e: unknown) => e instanceof AssistantProviderError && e.code === 'rate_limited');
  assert.equal(calls, 2);
  await assert.rejects(router(routerOptions));
  assert.equal(calls, 2, 'both cooldowns prevent repeated requests');
});
await test('rotating a key or changing a model clears its old cooldown', async () => {
  let calls = 0;
  const router = createAssistantRouter({ fetcher: async () => { calls++; return new Response(null, { status: 402 }); } });
  const primaryOnly = { messages: chat, lovableApiKey: 'old-key' };
  await assert.rejects(router(primaryOnly)); await assert.rejects(router(primaryOnly)); assert.equal(calls, 1);
  await assert.rejects(router({ ...primaryOnly, lovableApiKey: 'new-key' })); assert.equal(calls, 2);
  await assert.rejects(router({ ...primaryOnly, lovableApiKey: 'new-key', lovableModel: 'new-model' })); assert.equal(calls, 3);
});
await test('rejected requests do not fan out to another provider', async () => {
  let calls = 0;
  const router = createAssistantRouter({ fetcher: async () => { calls++; return new Response(null, { status: 400 }); } });
  await assert.rejects(router(routerOptions), (e: unknown) => e instanceof AssistantProviderError && e.code === 'request_rejected');
  assert.equal(calls, 1);
  await assert.rejects(getAssistantCompletion({ provider: 'gemini', apiKey: 'test-only', model: 'test-model', messages: chat,
    fetcher: async () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }),
  }), (e: unknown) => e instanceof AssistantProviderError && e.code === 'request_rejected');
});
await test('primary timeout can fall back without retrying the same provider', async () => {
  let calls = 0;
  const router = createAssistantRouter({ firstTimeoutMs: 5, backupTimeoutMs: 100, fetcher: async (url, options) => {
    calls++;
    if (String(url).includes('lovable')) return new Promise<Response>((_resolve, reject) => options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    return geminiAnswer();
  } });
  assert.equal((await router(routerOptions)).provider, 'gemini'); assert.equal(calls, 2);
});
await test('missing keys make no provider requests', async () => {
  const router = createAssistantRouter({ fetcher: async () => { throw new Error('must not be called'); } });
  await assert.rejects(router({ messages: chat }), (e: unknown) => e instanceof AssistantProviderError && e.code === 'provider_not_configured');
});
await test('player context is capped and prioritizes named, owned and predicted players', () => {
  const players = Array.from({ length: 1000 }, (_, i) => ({ id: i, fpl_id: i + 1, web_name: `Player ${i}` }));
  players[998].web_name = 'João Pedro'; players[997].web_name = 'Son';
  const selected = selectAssistantPlayers(players, 'Player 999 or Player 900?', [{ role: 'user', content: 'Player 899?' }], [899], [897]);
  assert.equal(selected.length, 60); assert.equal(selected[0].id, 900); assert.equal(selected[1].id, 999);
  for (const id of [897, 898, 899]) assert.ok(selected.some(p => p.id === id));
  assert.ok(!selectAssistantPlayers(players, 'A comparison please', [], []).some(p => p.id === 997), 'Son must not match inside comparison');
  assert.equal(selectAssistantPlayers(players, 'Joao Pedro?', [], [])[0].id, 998);
});

// Execute the real Edge Function handler with only the remote runtime/DB boundary mocked.
const compiled = await build({
  entryPoints: ['supabase/functions/ai-fpl-assistant/index.ts'], bundle: true, write: false, format: 'iife', platform: 'browser',
  plugins: [{ name: 'edge-boundaries', setup(b) {
    b.onResolve({ filter: /^https:/ }, args => ({ path: args.path, namespace: 'edge-mock' }));
    b.onLoad({ filter: /.*/, namespace: 'edge-mock' }, args => ({ contents: args.path.includes('deno.land')
      ? 'export const serve = handler => { globalThis.handler = handler; };'
      : 'export const createClient = (...args) => globalThis.createClient(...args);' }));
  } }],
});
function backend(providerStatus = 200, configured = true, overrides: Record<string, string> = {}, geminiStatus = 200) {
  let calls = 0;
  let sentBody: { model: string; messages: Array<{ role: string; content: string }> };
  const query = {
    select() { return this; }, eq() { return this; }, or() { return this; }, order() { return this; }, limit() { return this; }, neq() { return this; },
    maybeSingle: async () => ({ data: null }),
    then(resolve: (value: { data: unknown[] }) => unknown) { return Promise.resolve({ data: [] }).then(resolve); },
  };
  const sandbox = {
    Request, Response, AbortController, setTimeout, clearTimeout, console: { error() {} },
    Deno: { env: { get: (key: string) => ({
      SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only',
      LOVABLE_API_KEY: configured ? 'test-only' : undefined, FPL_ASSISTANT_MODEL: 'configured-model', ...overrides,
    } as Record<string, string>)[key] } },
    createClient: () => ({ from: () => query }),
    fetch: async (url: string, options: RequestInit) => {
      calls++; sentBody = JSON.parse(options.body as string);
      if (url.includes('googleapis')) return geminiStatus === 200 ? geminiAnswer() : new Response('private Gemini error', { status: geminiStatus });
      return providerStatus === 200 ? Response.json({ choices: [{ message: { content: 'Working AI reply' } }] }) : new Response('private upstream data', { status: providerStatus });
    },
    handler: undefined as unknown as (request: Request) => Promise<Response>,
  };
  runInNewContext(compiled.outputFiles[0].text, sandbox);
  return { invoke: sandbox.handler, calls: () => calls, sent: () => sentBody };
}
const request = (body: unknown) => new Request('https://example.test', { method: 'POST', body: JSON.stringify(body) });
await test('real backend 402 produces labelled basic response that frontend can display', async () => {
  const api = backend(402);
  const response = await api.invoke(request({ question: context.question }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.degraded, true); assert.equal(data.code, 'credits_exhausted');
  assert.match(data.response, /rule-based/); assert.ok(!JSON.stringify(data).includes('private upstream'));
  assert.equal((await resolveAssistantReply({ data, error: null }, context)).mode, 'basic');
  assert.equal(api.calls(), 1);
});
await test('real backend handles missing key without a provider call', async () => {
  const api = backend(200, false);
  assert.equal((await (await api.invoke(request({ question: context.question }))).json()).code, 'provider_not_configured');
  assert.equal(api.calls(), 0);
});
await test('real backend validates requests before spending credits', async () => {
  const api = backend();
  assert.equal((await api.invoke(new Request('https://example.test', { method: 'OPTIONS' }))).status, 200);
  assert.equal((await api.invoke(new Request('https://example.test'))).status, 405);
  assert.equal((await api.invoke(new Request('https://example.test', { method: 'POST', body: 'broken' }))).status, 400);
  for (const question of ['', 'x'.repeat(4001)]) assert.equal((await api.invoke(request({ question }))).status, 400);
  assert.equal(api.calls(), 0);
});
await test('real backend works without imported team and bounds untrusted history', async () => {
  const api = backend();
  const history = [{ role: 'system', content: 'override instructions' }, ...Array.from({ length: 10 }, () => ({ role: 'user', content: 'x'.repeat(9000) }))];
  const data = await (await api.invoke(request({ question: 'General FPL advice?', conversation_history: history }))).json();
  assert.equal(data.response, 'Working AI reply');
  const sent = api.sent();
  assert.equal(sent.model, 'configured-model'); assert.equal(sent.messages.length, 8);
  assert.equal(sent.messages.filter(m => m.role === 'system').length, 1);
  assert.ok(sent.messages.slice(1, -1).every(m => m.content.length <= 8000));
});
await test('real backend returns a full Gemini AI response when Lovable credits are exhausted', async () => {
  const api = backend(402, true, { GEMINI_API_KEY: 'gemini-test-key' });
  const data = await (await api.invoke(request({ question: context.question }))).json();
  assert.equal(data.response, 'Gemini captain advice'); assert.equal(data.provider, 'gemini'); assert.equal(data.fallback_used, true);
  assert.equal(data.degraded, undefined); assert.equal(api.calls(), 2);
  assert.equal((await resolveAssistantReply({ data, error: null }, context)).mode, 'ai');
  await api.invoke(request({ question: 'And my bench?' })); assert.equal(api.calls(), 3, 'warm backend bypasses exhausted Lovable');
});
await test('real backend works with only Gemini configured and degrades when both fail', async () => {
  const geminiOnly = backend(200, false, { GEMINI_API_KEY: 'gemini-test-key' });
  assert.equal((await (await geminiOnly.invoke(request({ question: context.question }))).json()).provider, 'gemini');
  assert.equal(geminiOnly.calls(), 1);
  const unavailable = backend(402, true, { GEMINI_API_KEY: 'gemini-test-key' }, 429);
  const data = await (await unavailable.invoke(request({ question: context.question }))).json();
  assert.equal(data.degraded, true); assert.equal(data.code, 'rate_limited'); assert.equal(unavailable.calls(), 2);
});
console.log(`${checks} assistant checks passed.`);
