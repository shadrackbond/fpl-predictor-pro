export type AssistantIssueCode =
  | 'credits_exhausted' | 'rate_limited' | 'provider_not_configured'
  | 'provider_auth_error' | 'provider_unavailable' | 'provider_timeout'
  | 'invalid_response' | 'context_unavailable';

export interface AssistantIssue {
  code: AssistantIssueCode;
  message: string;
}

const issueMessages: Record<AssistantIssueCode, string> = {
  credits_exhausted: 'The AI service has run out of credits. The app owner needs to replenish its AI balance to restore full AI replies. Retrying or importing a team will not fix this.',
  rate_limited: 'The AI service is temporarily rate limited. Please wait before trying again.',
  provider_not_configured: 'The AI service is not configured. The app owner needs to configure its provider key.',
  provider_auth_error: 'The AI service could not authenticate. The app owner needs to check its provider key.',
  provider_unavailable: 'The AI service is temporarily unavailable. Please try again later.',
  provider_timeout: 'The AI service took too long to respond. Please try again later.',
  invalid_response: 'The AI service returned an empty or unreadable answer. Please try again later.',
  context_unavailable: 'The assistant could not load its FPL data. Please try again later.',
};

export function assistantIssue(code: AssistantIssueCode): AssistantIssue {
  return { code, message: issueMessages[code] };
}

export function isAssistantIssueCode(value: unknown): value is AssistantIssueCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(issueMessages, value);
}

export class AssistantProviderError extends Error {
  constructor(public readonly code: AssistantIssueCode) {
    super(issueMessages[code]);
    this.name = 'AssistantProviderError';
  }
}

// One bounded request, with no automatic retries or second-provider spending.
export async function getAssistantCompletion({
  apiKey,
  model,
  messages,
  fetcher = fetch,
  timeoutMs = 30_000,
}: {
  apiKey: string;
  model: string;
  messages: Array<{ role: string; content: string }>;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, max_tokens: 2048 }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const code = response.status === 402 ? 'credits_exhausted'
        : response.status === 429 ? 'rate_limited'
        : [401, 403].includes(response.status) ? 'provider_auth_error'
        : 'provider_unavailable';
      // Do not log/return upstream bodies, which can contain provider internals.
      await response.body?.cancel();
      throw new AssistantProviderError(code);
    }
    let data;
    try {
      data = await response.json();
    } catch {
      throw new AssistantProviderError('invalid_response');
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new AssistantProviderError('invalid_response');
    }
    return content.trim();
  } catch (error) {
    if (controller.signal.aborted) throw new AssistantProviderError('provider_timeout');
    if (error instanceof AssistantProviderError) throw error;
    throw new AssistantProviderError('provider_unavailable');
  } finally {
    clearTimeout(timer);
  }
}

export function fallbackAssistantResponse(
  question: string,
  teamData: unknown,
  predictions: Record<string, number> = {},
  riskProfile = 'balanced',
): string {
  const lower = question.toLowerCase();
  const team = teamData && typeof teamData === 'object'
    ? teamData as { team_name?: string; free_transfers?: number; bank?: number }
    : null;
  let answer = 'Full conversational analysis is unavailable. Basic mode can offer general guidance on captaincy, transfers, bench choices and chips; it cannot answer detailed player comparisons.';
  if (lower.includes('captain')) {
    answer = 'Compare the highest projected scorers in your starting XI, then check expected minutes and availability before choosing a captain.';
  } else if (lower.includes('wildcard')) {
    answer = 'Consider a wildcard when several parts of your squad need fixing. If one or two transfers can solve the problems, consider saving the chip.';
  } else if (lower.includes('transfer') || /\bhit\b/.test(lower)) {
    answer = 'Compare transfer gains across several gameweeks. For a points hit, subtract its cost from the projected gain and check minutes and upcoming fixtures.';
  } else if (lower.includes('bench')) {
    answer = 'Compare expected minutes, projected points and availability, then select a legal starting formation. Basic mode cannot verify your best XI.';
  } else if (/\bchip\b|triple captain|free hit|bench boost/.test(lower)) {
    answer = 'Use the Chip Analysis panel for the fixture- and squad-based estimates. Check chip availability, the deadline and player minutes before activating a chip.';
  }
  const details: string[] = ['This is rule-based guidance, not an AI-generated analysis or a verified recommendation for your squad.'];
  if (team) {
    const transfers = Number(team.free_transfers);
    const bank = Number(team.bank);
    details.push(`Saved team: ${team.team_name || 'unnamed team'}${team.free_transfers != null && Number.isFinite(transfers) ? `; ${transfers} free transfer(s)` : ''}${team.bank != null && Number.isFinite(bank) ? `; £${bank.toFixed(1)}m in the bank` : ''}.`);
  }
  const count = Object.values(predictions).filter(value => typeof value === 'number' && Number.isFinite(value)).length;
  if (count) details.push(`${count} projection values were supplied; use the Predictions panel to compare named players.`);
  details.push(`Risk preference: ${['conservative', 'balanced', 'aggressive'].includes(riskProfile) ? riskProfile : 'balanced'}.`);
  return `**Answer:** ${answer}\n\n**Analysis:**\n${details.map(detail => `- ${detail}`).join('\n')}\n\n**Strategy Tip:** Check current team news and the gameweek deadline before making changes.`;
}
