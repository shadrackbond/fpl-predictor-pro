# Chip analysis through MCP

`run_chip_analysis` runs the same restored pre-PR #2 legacy chip rules used by
the app's Chip Analysis panel, through `buildChipContext` / `analyzeLegacyChips`. It calls `analyze-user-team` with
`chip_only: true` and `refresh_only: true`, forwarding the verified OAuth caller's
token. It uses the caller's most recently imported team and requires that import
to still exist. It accepts no arbitrary user or team identifier.

Before submitting analysis, the tool checks the endpoint's public, bodyless GET
capability response. This prevents an older deployment from silently ignoring
`chip_only` and refreshing saved data. If support is absent, it stops before POST.

The optional `gameweek` argument is an **official FPL event number**. The tool
resolves it to an internal database ID before invoking the app function. If
omitted, it uses the stored next event, falling back to current. An unresolved
event returns an error rather than silently analyzing GW1.

The response includes all four chips, history-count availability, recommended chip,
legacy ratings, candidates, free transfers and metadata tagged `chips-legacy`.
Used chips have an explicit unavailable result. Ratings are fixed heuristics,
not calibrated probabilities. No v2 expected gains, future chip windows or
readiness forecasts are calculated. The metadata preserves the target and
source-picks gameweeks and snapshot time; explain its legacy limitations.

This is a read-only, on-demand computation. It fetches official FPL public picks
and history and reads stored player predictions, using no LLM calls or AI credits.
It does not save the result, refresh team records, regenerate saved
transfer suggestions, or activate any chip. Normal app requests omit `chip_only`
and retain the existing persistence behavior. Public picks may lag transfers
and lineup changes made before an upcoming deadline; check the source-picks gameweek.

## Deployment and verification

1. Merge the changes and run `npm run build` to regenerate
   `supabase/functions/mcp/index.ts` from the MCP source.
2. Deploy **both** `analyze-user-team` and `mcp` to the existing Supabase project
   using the current deployment process and OAuth settings. The MCP function
   calls the chip-only mode in `analyze-user-team`; deploying only MCP is not enough.
3. Refresh the custom MCP connection's tool metadata in ChatGPT. Check that
   `run_chip_analysis` appears alongside the four existing tools.
4. With an imported team, ask "Run my chip analysis for the next gameweek."
   Verify the target event, source picks and warnings. Confirm that saved team,
   chip-analysis rows and transfer suggestions were not changed.

No additional secret, AI API key, database migration or OAuth permission is needed.

```bash
npm run test:mcp
npm run test:chips
npm run typecheck
npm run build
```

The MCP regression checks mock database/HTTP boundaries and exercise the actual
tool and Edge Function handlers, including user scoping, event mapping,
authentication, remote failures and the chip-only no-write path. They consume no
AI quota and do not call live FPL endpoints.
