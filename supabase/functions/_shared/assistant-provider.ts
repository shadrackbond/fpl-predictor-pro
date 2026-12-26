import { AssistantProviderError, type AssistantIssueCode } from './assistant-response.ts';

export type AssistantProvider = 'lovable' | 'gemini';
export interface AssistantChatMessage { role: string; content: string }

interface CompletionOptions {
  provider?: AssistantProvider;
  apiKey: string;
  model: string;
  messages: AssistantChatMessage[];
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

function retryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.min(86_400_000, Math.max(1000, ms)) : undefined;
}

function geminiBody(messages: AssistantChatMessage[]) {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const message of messages) {
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    const role = message.role === 'assistant' ? 'model' : 'user';
    const previous = contents[contents.length - 1];
    if (previous?.role === role) previous.parts.push({ text: message.content });
    else contents.push({ role, parts: [{ text: message.content }] });
  }
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  return {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    generationConfig: { maxOutputTokens: 2048 },
  };
}

// Exactly one request to the selected provider. Keys are headers, never URL params.
export async function getAssistantCompletion({
  provider = 'lovable', apiKey, model, messages, fetcher = fetch, timeoutMs = 18_000,
}: CompletionOptions): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const isGemini = provider === 'gemini';
    const response = await fetcher(isGemini
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.replace(/^models\//, ''))}:generateContent`
      : 'https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: isGemini
        ? { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' }
        : { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(isGemini ? geminiBody(messages) : { model, messages, max_tokens: 2048 }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const code: AssistantIssueCode = response.status === 402 ? 'credits_exhausted'
        : response.status === 429 ? 'rate_limited'
        : [401, 403].includes(response.status) ? 'provider_auth_error'
        : [408, 504].includes(response.status) ? 'provider_timeout'
        : response.status >= 400 && response.status < 500 ? 'request_rejected'
        : 'provider_unavailable';
      const wait = retryAfter(response.headers.get('Retry-After'));
      // Never log or return upstream bodies, keys or prompts.
      await response.body?.cancel();
      throw new AssistantProviderError(code, wait);
    }
    let data;
    try { data = await response.json(); } catch { throw new AssistantProviderError('invalid_response'); }
    const candidate = data?.candidates?.[0];
    if (isGemini && (data?.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'RECITATION'].includes(candidate?.finishReason))) {
      throw new AssistantProviderError('request_rejected');
    }
    const content = isGemini
      ? (Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [])
        .filter((part: { thought?: boolean; text?: unknown }) => !part.thought && typeof part.text === 'string')
        .map((part: { text: string }) => part.text).join('\n')
      : data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new AssistantProviderError('invalid_response');
    return content.trim();
  } catch (error) {
    if (controller.signal.aborted) throw new AssistantProviderError('provider_timeout');
    if (error instanceof AssistantProviderError) throw error;
    throw new AssistantProviderError('provider_unavailable');
  } finally {
    clearTimeout(timer);
  }
}

interface RouterOptions {
  lovableApiKey?: string;
  geminiApiKey?: string;
  lovableModel?: string;
  geminiModel?: string;
  primaryProvider?: AssistantProvider;
  messages: AssistantChatMessage[];
}

export function createAssistantRouter({ fetcher = fetch, now = Date.now, firstTimeoutMs = 12_000, backupTimeoutMs = 18_000 } = {}) {
  // Best-effort cooldown per warm Edge isolate; no database dependency or raw error logging.
  const cooldowns = new Map<AssistantProvider, { key: string; model: string; until: number; error: AssistantProviderError }>();
  return async (options: RouterOptions) => {
    const primary = options.primaryProvider || 'lovable';
    const order: AssistantProvider[] = primary === 'gemini' ? ['gemini', 'lovable'] : ['lovable', 'gemini'];
    let lastError = new AssistantProviderError('provider_not_configured');
    let attempted = 0;
    for (const provider of order) {
      const apiKey = (provider === 'gemini' ? options.geminiApiKey : options.lovableApiKey)?.trim();
      if (!apiKey) continue;
      const model = (provider === 'gemini' ? options.geminiModel : options.lovableModel)?.trim()
        || (provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'google/gemini-3.8-flash');
      const cooldown = cooldowns.get(provider);
      if (cooldown?.key === apiKey && cooldown.model === model && cooldown.until > now()) {
        lastError = cooldown.error;
        continue;
      }
      try {
        attempted++;
        const content = await getAssistantCompletion({
          provider, apiKey, model, messages: options.messages, fetcher,
          timeoutMs: attempted === 1 && provider === primary ? firstTimeoutMs : backupTimeoutMs,
        });
        cooldowns.delete(provider);
        return { content, provider, model, fallback_used: provider !== primary };
      } catch (error) {
        if (!(error instanceof AssistantProviderError)) throw error;
        // Bad/blocked requests must not be retried against another model.
        if (error.code === 'request_rejected') throw error;
        lastError = error;
        const wait = error.retryAfterMs ?? (error.code === 'credits_exhausted' ? 15 * 60_000
          : error.code === 'rate_limited' ? 60_000
          : error.code === 'provider_auth_error' ? 5 * 60_000 : 15_000);
        cooldowns.set(provider, { key: apiKey, model, until: now() + wait, error });
      }
    }
    throw lastError;
  };
}
