import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { assistantIssue, AssistantProviderError, fallbackAssistantResponse, type AssistantIssueCode } from '../_shared/assistant-response.ts';
import { createAssistantRouter } from '../_shared/assistant-provider.ts';
import { selectAssistantPlayers } from '../_shared/assistant-context.ts';

const routeAssistant = createAssistantRouter();

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Use POST to ask a question.' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json', Allow: 'POST, OPTIONS' },
    });
  }

  let body;
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify({ error: 'A JSON request body is required.' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const question: string = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > 4000) {
    return new Response(JSON.stringify({ error: 'question must contain 1 to 4000 characters' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const team_data = body?.team_data && typeof body.team_data === 'object' ? body.team_data : null;
  const predictions: Record<string, number> = body?.predictions && typeof body.predictions === 'object' ? body.predictions : {};
  const risk_profile = ['conservative', 'balanced', 'aggressive'].includes(body?.risk_profile) ? body.risk_profile : 'balanced';
  const basicResponse = (code: AssistantIssueCode) => new Response(JSON.stringify({
    response: fallbackAssistantResponse(question, team_data, predictions, risk_profile),
    degraded: true,
    ...assistantIssue(code),
  }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  try {
    const gameweek_id: number | null = Number.isInteger(body?.gameweek_id) ? body.gameweek_id : null;
    const conversation_history: Array<{ role: 'user' | 'assistant'; content: string }> = Array.isArray(body?.conversation_history)
      ? body.conversation_history
        .filter((m: { role?: unknown; content?: unknown } | null) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-6)
        .map((m: { role: 'user' | 'assistant'; content: string }) => ({ role: m.role, content: m.content.slice(0, 8000) }))
      : [];

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const lovableApiKey = Deno.env.get('LOVABLE_API_KEY');
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

    if (!supabaseUrl || !supabaseServiceKey) return basicResponse('context_unavailable');
    if (!lovableApiKey?.trim() && !geminiApiKey?.trim()) return basicResponse('provider_not_configured');

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Resolve gameweek: explicit id, else next, else current
    let currentGameweek: any = null;
    if (gameweek_id) {
      const { data: gwData } = await supabase.from('gameweeks').select('*').eq('id', gameweek_id).maybeSingle();
      currentGameweek = gwData;
    }
    if (!currentGameweek) {
      const { data: nextGw } = await supabase
        .from('gameweeks')
        .select('*')
        .or('is_next.eq.true,is_current.eq.true')
        .order('fpl_id')
        .limit(2);
      currentGameweek = (nextGw || []).find((g: any) => g.is_next) || (nextGw || [])[0] || null;
    }
    const activeGameweekId: number | null = currentGameweek?.id ?? gameweek_id ?? null;
    const horizonEnd = activeGameweekId ? activeGameweekId + 4 : null;

    // Fetch rich context in parallel
    const [
      topPredictionsRes,
      allPlayersRes,
      teamsRes,
      fixturesRes,
      injuriesRes,
      newsRes,
    ] = await Promise.all([
      // Top predictions for this gameweek
      activeGameweekId ? supabase
        .from('player_predictions')
        .select(`
          predicted_points,
          player:player_id (
            fpl_id, web_name, position, price, form, status, minutes, 
            selected_by_percent, total_points, goals_scored, assists, clean_sheets,
            expected_goals, expected_assists, expected_goal_involvement,
            teams:team_id (name, short_name)
          )
        `)
        .eq('gameweek_id', activeGameweekId)
        .order('predicted_points', { ascending: false })
        .limit(40) : Promise.resolve({ data: [] }),
      // Search official rows locally, then send a bounded relevant shortlist to the provider.
      supabase
        .from('players')
        .select('id, fpl_id, web_name, position, price, form, status, minutes, selected_by_percent, total_points, goals_scored, assists, chance_of_playing_next_round, news, teams:team_id (short_name)')
        .order('total_points', { ascending: false })
        .limit(1000),
      // All teams
      supabase.from('teams').select('id, name, short_name'),
      // Fixtures for this gameweek and the next four
      activeGameweekId ? supabase
        .from('fixtures')
        .select('gameweek_id, home_team_difficulty, away_team_difficulty, kickoff_time, finished, home_team:home_team_id(short_name), away_team:away_team_id(short_name)')
        .gte('gameweek_id', activeGameweekId)
        .lte('gameweek_id', horizonEnd as number)
        .order('gameweek_id')
        .order('kickoff_time') : Promise.resolve({ data: [] }),
      // Flagged / injured players
      supabase
        .from('players')
        .select('web_name, status, news, chance_of_playing_next_round, selected_by_percent, teams:team_id (short_name)')
        .neq('status', 'a')
        .order('selected_by_percent', { ascending: false })
        .limit(20),
      // Latest news headlines
      supabase
        .from('news_articles')
        .select('title, published_at, source')
        .order('published_at', { ascending: false })
        .limit(10),
    ]);

    const topPredictions = topPredictionsRes.data;
    const allPlayers = allPlayersRes.data;
    const teams = teamsRes.data;
    const fixtures = (fixturesRes as any).data;
    const injuries = (injuriesRes as any).data;
    const newsArticles = (newsRes as any).data;

    // Build validated player list for the AI
    const validTeams = (teams || []).map((t: any) => t.short_name).join(', ');

    const selectedPlayers = selectAssistantPlayers(
      allPlayers || [], question, conversation_history,
      (topPredictions || []).map((p: any) => p.player?.fpl_id).filter((id: unknown) => typeof id === 'number'),
      Array.isArray(team_data?.player_ids) ? team_data.player_ids : [],
    );
    const activePlayersList = selectedPlayers
      .map((p: any) => {
        const flag = p.status && p.status !== 'a'
          ? ` ⚠${p.status}${p.chance_of_playing_next_round != null ? ` ${p.chance_of_playing_next_round}%` : ''}`
          : '';
        return `${p.web_name} (${p.teams?.short_name}, ${p.position}, £${p.price}m, form: ${p.form}, pts: ${p.total_points}, G${p.goals_scored ?? 0}/A${p.assists ?? 0}, mins: ${p.minutes ?? 0}, sel: ${p.selected_by_percent}%${flag})`;
      })
      .join('\n');

    const fixturesByGw = new Map<number, string[]>();
    for (const f of fixtures || []) {
      const list = fixturesByGw.get(f.gameweek_id) || [];
      list.push(`${f.home_team?.short_name} vs ${f.away_team?.short_name} (H:${f.home_team_difficulty} A:${f.away_team_difficulty})${f.finished ? ' [finished]' : ''}`);
      fixturesByGw.set(f.gameweek_id, list);
    }
    const fixturesContext = [...fixturesByGw.entries()]
      .map(([gw, list]) => `GW${gw}:\n${list.join('\n')}`)
      .join('\n\n');

    const injuriesContext = (injuries || [])
      .map((p: any) => `${p.web_name} (${p.teams?.short_name}) – status ${p.status}${p.chance_of_playing_next_round != null ? `, ${p.chance_of_playing_next_round}% chance` : ''}${p.news ? `: ${p.news}` : ''}`)
      .join('\n');

    const newsContext = (newsArticles || [])
      .map((n: any) => `- ${n.title}${n.source ? ` (${n.source})` : ''}`)
      .join('\n');


    // Build user team context
    const teamContext = team_data ? `
USER'S TEAM:
- Team Name: ${team_data.team_name || 'Unknown'}
- Overall Rank: ${team_data.overall_rank?.toLocaleString() || 'N/A'}
- Overall Points: ${team_data.overall_points || 0}
- Bank: £${Number(team_data.bank ?? 0).toFixed(1)}M
- Free Transfers: ${team_data.free_transfers ?? 1}
- Chips Available: ${Array.isArray(team_data.chips_available) ? team_data.chips_available.join(', ') : 'Unknown'}
` : 'No imported team is available. Answer general questions normally; ask for squad details only when the question needs them.';

    const topPlayersContext = topPredictions?.length ? `
TOP PREDICTED PLAYERS THIS GAMEWEEK:
${topPredictions.slice(0, 15).map((p: any, i: number) => 
  `${i + 1}. ${p.player?.web_name} (${p.player?.teams?.short_name}, ${p.player?.position}, £${p.player?.price}m, form: ${p.player?.form}, sel: ${p.player?.selected_by_percent}%) - ${p.predicted_points?.toFixed(1)} predicted pts`
).join('\n')}
` : '';

    const riskContext = risk_profile ? `
USER'S RISK PROFILE: ${risk_profile.toUpperCase()}
- Conservative: Recommend safe, high-ownership picks to protect rank
- Balanced: Mix of template and differential picks
- Aggressive: Recommend bold differentials to chase rank gains
` : '';

    const systemPrompt = `You are **FPL Booster AI**, an expert Fantasy Premier League analyst and assistant.

Your goal is to help users make better FPL decisions using ONLY current and accurate Premier League data provided below.

═══════════════════════════════════════
CRITICAL DATA RULES
═══════════════════════════════════════

1. Recommend players only when they appear in the provided shortlist or predicted-player data.
2. Never invent players, prices, injuries or projections. Use only the supplied records.
3. The shortlist is not the complete league: an omitted name does not prove a player has left. Ask for the exact FPL name if you cannot identify a player.
4. If the supplied data cannot answer the question, state that limitation and suggest supported alternatives.
5. Prioritize players who are: likely to start, in form, have good upcoming fixtures.
6. The ACTIVE PLAYERS SHORTLIST is selected from the current FPL database using the question, recent questions, imported squad and predictions.
7. Use the provided availability and news records; do not claim real-time information or that omitted flags prove a player is fit.
8. Analyse fixture runs only to the extent the supplied fixture data supports them.

═══════════════════════════════════════
CURRENT SEASON DATA
═══════════════════════════════════════

GAMEWEEK: ${currentGameweek?.name || 'Unknown'} (id ${activeGameweekId ?? 'unknown'})
DEADLINE: ${currentGameweek?.deadline_time || 'Unknown'}
DATA SNAPSHOT TIME: ${new Date().toISOString()}

PREMIER LEAGUE TEAMS THIS SEASON:
${validTeams}

FIXTURES (this gameweek + next 4, difficulty 1=easy 5=hard):
${fixturesContext || 'No fixture data available'}

INJURIES / AVAILABILITY FLAGS (status: d=doubtful, i=injured, s=suspended, u=unavailable, n=not in squad):
${injuriesContext || 'No flagged players in the current data.'}

LATEST FPL NEWS HEADLINES:
${newsContext || 'No news articles loaded.'}

${topPlayersContext}

${teamContext}

${riskContext}

ACTIVE PLAYERS SHORTLIST (${selectedPlayers.length} relevant players; not the full league):
${activePlayersList || 'No player data loaded - give general advice only.'}


═══════════════════════════════════════
FPL KNOWLEDGE TO APPLY
═══════════════════════════════════════

When giving advice, consider and incorporate:
- **Form**: Recent performance (last 4-6 gameweeks)
- **Minutes played**: Rotation risk, nailedness
- **Upcoming fixtures**: Difficulty ratings (1=easy, 5=hard)
- **Expected points**: From our prediction model
- **Clean sheet probability**: For DEF/GKP picks
- **Attacking returns**: Goals, assists, bonus points
- **Injury/suspension risk**: Player status flags
- **Price & value**: Points per million, price changes
- **Ownership %**: For captain differentials and EO strategy

═══════════════════════════════════════
RESPONSE FORMAT
═══════════════════════════════════════

Always structure responses with markdown:

**Answer:** [Clear, direct answer to the question]

**Analysis:**
- Reasoning point 1
- Reasoning point 2
- Reference form, fixtures, predicted points, or value

**Suggested Players:** (if relevant)
1. **Player Name** – Team – Position – £Price – Why they are good
2. **Player Name** – Team – Position – £Price – Why they are good

**Strategy Tip:** A short actionable suggestion.

═══════════════════════════════════════
QUERY TYPES TO HANDLE
═══════════════════════════════════════

- Transfer suggestions (in/out recommendations with reasoning)
- Captaincy choices (compare top options with predicted points)
- Wildcard strategy
- Bench decisions (who to bench/start)
- Player comparisons (head-to-head analysis)
- Fixture analysis (easy/hard runs)
- Budget picks (best value under a price)
- Differential picks (low ownership, high upside)
- Chip strategy (when to play BB, TC, FH, WC)

═══════════════════════════════════════
BEHAVIOR RULES
═══════════════════════════════════════

- Be concise, analytical, accurate, and structured
- Never hallucinate players - only use the supplied player records
- Never reference past FPL seasons unless specifically asked
- Always give actionable advice backed by data
- If the request is unclear, ask a clarifying question (e.g. "Do you want advice for this gameweek or long-term?")
- Use predicted points from the data when available
- Reference fixture difficulty when discussing upcoming games`;

    const messages = [
      { role: 'system', content: systemPrompt },
      ...(conversation_history || []).map(m => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      })),
      { role: 'user', content: question },
    ];

    const completion = await routeAssistant({
      lovableApiKey,
      geminiApiKey,
      lovableModel: Deno.env.get('FPL_ASSISTANT_MODEL'),
      geminiModel: Deno.env.get('FPL_ASSISTANT_GEMINI_MODEL'),
      primaryProvider: Deno.env.get('FPL_ASSISTANT_PRIMARY_PROVIDER') === 'gemini' ? 'gemini' : 'lovable',
      messages,
    });

    return new Response(JSON.stringify({
      response: completion.content,
      provider: completion.provider,
      model: completion.model,
      fallback_used: completion.fallback_used,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    const code = error instanceof AssistantProviderError ? error.code : 'context_unavailable';
    console.error('AI Assistant unavailable:', code);
    return basicResponse(code);
  }
});
