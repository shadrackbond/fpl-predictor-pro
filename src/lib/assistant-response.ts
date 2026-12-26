import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';
import { assistantIssue, fallbackAssistantResponse, isAssistantIssueCode } from '../../supabase/functions/_shared/assistant-response';

export interface AssistantReply {
  content: string;
  mode: 'ai' | 'basic' | 'error';
  notice?: string;
}

interface AssistantContext {
  question: string;
  teamData?: unknown;
  predictions?: Record<string, number>;
}

export async function resolveAssistantReply(
  result: { data: unknown; error: unknown },
  context: AssistantContext,
): Promise<AssistantReply> {
  let payload = result.data;
  let status = 0;
  if (result.error instanceof FunctionsHttpError) {
    status = result.error.context.status;
    try {
      payload = await result.error.context.clone().json();
    } catch {
      // Some gateway errors are HTML or empty. Still report their status safely.
    }
  } else if (result.error instanceof FunctionsFetchError || result.error instanceof FunctionsRelayError) {
    return { mode: 'error', content: 'The assistant could not be reached. Check your connection and try again.' };
  } else if (result.error) {
    return { mode: 'error', content: 'The assistant request failed. Please try again.' };
  }

  const body = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  // These are gateway/session failures, not failures inside our AI provider.
  if ([401, 403].includes(status)) {
    return { mode: 'error', content: 'Your session could not be verified. Sign in again and retry your question.' };
  }
  if (status === 404) return { mode: 'error', content: 'The assistant service is not deployed at this address. The app owner needs to deploy ai-fpl-assistant.' };
  if (status === 400 || status === 413) return { mode: 'error', content: 'The assistant could not accept that question. Try a shorter, non-empty question.' };

  const response = typeof body.response === 'string' ? body.response.trim() : '';
  const code = isAssistantIssueCode(body.code) ? body.code
    : status === 402 ? 'credits_exhausted'
    : status === 429 ? 'rate_limited'
    : status === 504 ? 'provider_timeout'
    : status >= 500 ? 'provider_unavailable'
    : body.degraded === true ? 'provider_unavailable'
    : null;

  if (code) {
    return {
      mode: 'basic',
      notice: assistantIssue(code).message,
      // Legacy HTTP errors contain an error sentence in `response`, not advice.
      content: !status && body.degraded === true && response ? response
        : fallbackAssistantResponse(context.question, context.teamData, context.predictions),
    };
  }
  if (status || body.error) return { mode: 'error', content: 'The assistant request failed. Please try again.' };
  if (!response) return { mode: 'error', content: 'The assistant returned an empty or unreadable answer. Please try again.' };
  return { mode: 'ai', content: response };
}
