import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

const failure = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

export default defineTool({
  name: "run_chip_analysis",
  title: "Run my FPL chip analysis",
  description:
    "Run the app's restored legacy chip analysis for the signed-in user's latest imported team. Returns Wildcard, Free Hit, Bench Boost and Triple Captain recommendations, legacy heuristic ratings, candidates and limitations. Ratings are not calibrated probabilities; no expected gains are calculated. Defaults to the next gameweek, then current. Uses public FPL picks/history and stored player predictions and no AI credits; does not save changes or activate chips.",
  inputSchema: {
    gameweek: z.number().int().min(1).max(100).optional()
      .describe("Official FPL gameweek number, not an internal database ID. Omit to plan for the next gameweek, or current if no next event is set."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  handler: async ({ gameweek }, ctx) => {
    if (!ctx.isAuthenticated() || !ctx.getUserId()) return failure("Not authenticated");

    try {
      const supabase = supabaseForUser(ctx);
      const { data: team, error: teamError } = await supabase
        .from("user_teams")
        .select("fpl_team_id")
        .eq("user_id", ctx.getUserId())
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (teamError) return failure("Your saved team could not be loaded. Please try again.");
      if (!team) return failure("No team saved yet. Import your FPL team in the app first.");
      if (!Number.isInteger(team.fpl_team_id) || team.fpl_team_id <= 0) {
        return failure("The saved FPL Team ID is invalid. Import your team again in the app.");
      }

      // The app endpoint accepts internal IDs. Resolve the official number explicitly.
      const query = () => supabase.from("gameweeks").select("id, fpl_id");
      let event = await (gameweek !== undefined
        ? query().eq("fpl_id", gameweek)
        : query().eq("is_next", true)).maybeSingle();
      if (!event.error && !event.data && gameweek === undefined) {
        event = await query().eq("is_current", true).maybeSingle();
      }
      if (event.error || !event.data || !Number.isInteger(event.data.id) ||
          !Number.isInteger(event.data.fpl_id) || event.data.fpl_id < 1) {
        return failure("The requested gameweek could not be resolved. Refresh the app's FPL data and try again.");
      }

      // Old endpoints strip unknown JSON fields, including chip_only. Probe with
      // a bodyless GET before POST so an older deployment cannot refresh records.
      const capability = await supabase.functions.invoke("analyze-user-team", {
        method: "GET", timeout: 10000,
      });
      if (capability.error || capability.data?.capabilities?.chip_only !== true) {
        return failure("Deploy the latest analyze-user-team function to enable read-only chip analysis, then try again.");
      }

      // supabaseForUser forwards the verified caller token; never use a service key here.
      const { data, error } = await supabase.functions.invoke("analyze-user-team", {
        body: {
          fpl_team_id: team.fpl_team_id,
          gameweek_id: event.data.id,
          refresh_only: true,
          chip_only: true,
        },
        timeout: 60000,
      });
      if (error) return failure("Chip analysis could not complete. Check the analyze-user-team deployment and FPL data availability, then try again.");
      if (data?.code === "PICKS_NOT_PUBLIC") {
        return failure("FPL has not made this team's squad public yet. Try again after its gameweek deadline.");
      }
      if (data?.error || !Array.isArray(data?.chips) || data.chips.length !== 4 ||
          !Array.isArray(data?.availability) || data?.meta?.version !== 'chips-legacy' ||
          data?.meta?.target_gameweek !== event.data.fpl_id) {
        return failure("A valid chip analysis was not returned for the requested gameweek. Deploy the latest analyze-user-team function and try again.");
      }

      // Return the chip engine output only, without account records or unrelated analysis.
      const result = {
        chips: data.chips,
        availability: data.availability,
        recommended_chip: data.recommended_chip ?? null,
        free_transfers: data.free_transfers ?? null,
        meta: data.meta,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    } catch {
      return failure("Chip analysis is temporarily unavailable. Please try again.");
    }
  },
});
