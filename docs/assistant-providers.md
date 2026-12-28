# Assistant provider setup

The FPL chat assistant can use two independent provider accounts:

1. Lovable AI gateway, using the existing server-side `LOVABLE_API_KEY`.
2. Direct Google Gemini API, using the new server-side `GEMINI_API_KEY`.

The default order is Lovable then Gemini. A Gemini answer is a full AI response,
not the rule-based fallback. Predictions and chip calculations remain statistical;
this integration adds no AI calls to those features or the news scraper.

The app chat and MCP server share the FPL guidance in
`supabase/functions/_shared/fpl-assistant-guidelines.ts`: data validation,
decision factors, risk preferences and the Answer / Analysis / Suggested Players
/ Strategy Tip format. `npm run build` regenerates the MCP function with these
instructions. Deploy both `ai-fpl-assistant` and `mcp` after changing the shared
guidance; refresh the connected MCP tool metadata in ChatGPT afterward. This
changes instructions only, not OAuth settings, tool permissions or API usage.

## Production setup

In the Supabase project dashboard, open **Edge Functions → Secrets** and add
`GEMINI_API_KEY` with your Google AI Studio key as its value. Leave your existing
`LOVABLE_API_KEY` in place. The key must be available to the Edge Function, not
just to the frontend hosting service. No frontend environment change is needed.

After merging the code, deploy the function to the same Supabase project used by
the frontend:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy ai-fpl-assistant
```

Alternatively, configure the secrets through the CLI using an ignored local file:

```bash
cp supabase/functions/.env.example supabase/functions/.env.local
```

Edit `.env.local` locally and fill in `GEMINI_API_KEY` before continuing. Keep
`LOVABLE_API_KEY` commented out if the existing production secret should be kept.
Do not upload a blank key or paste a real key into a shell command, chat or Git.

```bash
supabase secrets set --env-file supabase/functions/.env.local --project-ref YOUR_PROJECT_REF
supabase functions deploy ai-fpl-assistant --project-ref YOUR_PROJECT_REF
```

For local development, start Supabase and serve the function with those secrets:

```bash
supabase start
supabase functions serve ai-fpl-assistant --env-file supabase/functions/.env.local
```

Use the local project's URL and publishable key in the frontend for local testing.
Supabase provides its database URL and service-role key to the function runtime.

## Settings

| Server secret | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | unset | Enables direct Gemini. |
| `LOVABLE_API_KEY` | existing secret | Enables the Lovable gateway. Either provider can run alone. |
| `FPL_ASSISTANT_PRIMARY_PROVIDER` | `lovable` | Provider tried first: `lovable` or `gemini`. |
| `FPL_ASSISTANT_GEMINI_MODEL` | `gemini-3.5-flash-lite` | Google model ID; do not use the Lovable `google/` prefix. |
| `FPL_ASSISTANT_MODEL` | `google/gemini-3.8-flash` | Lovable gateway model ID. |

To use your new Gemini key immediately while Lovable has no credits, set
`FPL_ASSISTANT_PRIMARY_PROVIDER=gemini`. Lovable becomes the backup in this mode.
To use Gemini alone, configure only its key. This setting changes request order;
it does not enable a paid plan. Actual free-tier eligibility, quotas and billing
are controlled by the Google project associated with the key.

## Failure handling and quota controls

- A successful first provider stops the chain; the other provider receives no request.
- Credit exhaustion (402), rate limiting (429), authentication failures, network
  failures, timeouts, 5xx responses and empty/malformed responses can trigger one
  attempt against the other configured provider. There are no same-provider retries.
- Invalid requests or blocked Gemini responses do not fan out to another provider.
- Each call has a 2,048-token output cap. The first preferred-provider attempt has
  a 12-second timeout; a backup attempt has an 18-second timeout. The frontend has
  a 45-second request timeout, including FPL context loading.
- Warm Edge Function instances skip an exhausted provider for 15 minutes, a rate
  limited provider for `Retry-After` (or 60 seconds), an authentication failure for
  5 minutes, and other temporary failures for 15 seconds. Changing a key or model
  resets its cooldown. A restart can probe a provider again: these cooldowns are
  in-memory, not a durable, project-wide budget or rate limiter.
- At most 60 relevant player records are sent, prioritizing question mentions,
  imported squad IDs, recent questions and top projections. Availability context
  is capped at 20 flags and news at 10 headlines. The prompt explicitly says this
  is a shortlist, so an omitted player must not be described as unavailable.
- Gemini calls use the native `generateContent` endpoint, with the key in the
  `x-goog-api-key` header. No Gemini SDK or extra package is required. System
  instructions and conversation history are mapped to the native request format;
  thought-marked response parts are excluded from the returned answer.

Successful responses include `response`, `provider`, `model`, and `fallback_used`.
If all configured providers fail, the existing basic advice remains clearly
labelled with `degraded: true` and a safe reason `code`. Logs contain the reason
code only, not keys, raw provider error bodies, or prompts.

## Verify the integration

```bash
npm run test:assistant
npm run typecheck
npm run build
```

Automated tests mock the provider boundaries and consume no AI quota. They cover
Lovable 402 → Gemini success, no call to Gemini after primary success, Gemini-only
configuration, native request formatting, response validation, cooldowns,
timeouts, both-provider failures, and the real Edge handler/frontend response path.

For a live smoke test after setting the secret and deploying, temporarily prefer
Gemini and send a short FPL question through the app. Inspect the function response
for `provider: "gemini"` with no `degraded` flag. Restore the default provider order
if desired. A live test uses your actual quota; no live call is part of the test script.

If you see `provider_not_configured`, check the Edge Function secrets. If you see
`provider_auth_error`, verify the key and project access. For `rate_limited`, check
the project's current Gemini quota; more keys in the same project do not create
more quota. For `request_rejected`, check the model ID and request configuration.

Official references: [Gemini text generation](https://ai.google.dev/gemini-api/docs/text-generation),
[model information](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite),
[API pricing](https://ai.google.dev/gemini-api/docs/pricing), and
[rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).
