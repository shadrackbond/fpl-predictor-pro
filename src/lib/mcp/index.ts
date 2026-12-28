import { auth, defineMcp } from "@lovable.dev/mcp-js";
import getMyTeamTool from "./tools/get-my-team";
import getTopPredictionsTool from "./tools/get-top-predictions";
import searchPlayersTool from "./tools/search-players";
import getGameweekFixturesTool from "./tools/get-gameweek-fixtures";
import runChipAnalysisTool from "./tools/run-chip-analysis";
import { FPL_ASSISTANT_GUIDELINES } from "../../../supabase/functions/_shared/fpl-assistant-guidelines";

const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "fpl-predictor-pro",
  title: "FPL Predictor Pro",
  version: "0.2.0",
  instructions: `FPL Predictor Pro: use get_my_team for the manager's squad, get_top_predictions for projections, search_players for player records, get_gameweek_fixtures for fixtures, and run_chip_analysis to run the app's statistical chip engine. Tools are read-only. Do not invent missing data or treat internal IDs as FPL event numbers.

${FPL_ASSISTANT_GUIDELINES}

MCP WORKFLOW
- For personal advice, retrieve get_my_team first and validate the returned squad. Do not repeat private account identifiers in the answer.
- Retrieve relevant predictions and fixtures; use search_players to verify discussed names. State the returned event and any data limitations.
- Prefer current-event defaults when internal ID mappings are unknown. For upcoming decisions, obtain the intended event's data before making recommendations.
- Missing tool results or incomplete records must be described as unavailable, not filled from memory.
- For chip recommendations, call run_chip_analysis directly. Its gameweek argument is an official FPL number; omission selects next, then current. Use its returned candidates and recommendations as the chip analysis source, and state target/source-picks gameweeks, freshness and warnings. It validates official picks independently of get_my_team; do not substitute a mismatched saved squad. Expected gains and model confidence are not success probabilities. Insufficient data is not a recommendation to use a chip.
- These tools cannot submit transfers, activate chips or change a team. Never claim to have performed those actions.`,
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [getMyTeamTool, getTopPredictionsTool, searchPlayersTool, getGameweekFixturesTool, runChipAnalysisTool],
});
