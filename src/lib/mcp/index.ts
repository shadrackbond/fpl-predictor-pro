import { auth, defineMcp } from "@lovable.dev/mcp-js";
import getMyTeamTool from "./tools/get-my-team";
import getTopPredictionsTool from "./tools/get-top-predictions";
import searchPlayersTool from "./tools/search-players";
import getGameweekFixturesTool from "./tools/get-gameweek-fixtures";
import { FPL_ASSISTANT_GUIDELINES } from "../../../supabase/functions/_shared/fpl-assistant-guidelines";

const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "fpl-predictor-pro",
  title: "FPL Predictor Pro",
  version: "0.1.0",
  instructions: `FPL Predictor Pro: use get_my_team for the signed-in manager's squad, get_top_predictions for app projections, search_players for verified player records, and get_gameweek_fixtures for fixtures. These tools are read-only. Follow the FPL assistant guidelines below; do not invent missing data or treat internal IDs as FPL event numbers.

${FPL_ASSISTANT_GUIDELINES}

MCP WORKFLOW
- For personal advice, retrieve get_my_team first and validate the returned squad. Do not repeat private account identifiers in the answer.
- Retrieve relevant predictions and fixtures; use search_players to verify discussed names. State the returned event and any data limitations.
- Prefer current-event defaults when internal ID mappings are unknown. For upcoming decisions, obtain the intended event's data before making recommendations.
- Missing tool results or incomplete records must be described as unavailable, not filled from memory.
- These tools cannot submit transfers, activate chips or change a team. Never claim to have performed those actions.`,
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [getMyTeamTool, getTopPredictionsTool, searchPlayersTool, getGameweekFixturesTool],
});
