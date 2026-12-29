import { CHIP_ANALYSIS_VERSION, type ChipAnalysisMeta } from '../../supabase/functions/_shared/chip-analysis';

export const TEAM_ANALYSIS_MAX_AGE_MS = 5 * 60 * 1000;
export const teamAnalysisKey = (userId: string | null, teamId: number | null, gameweekId: number | null) =>
  ['team-analysis', userId, teamId, gameweekId] as const;

export function matchesTeamAnalysis(data: { team?: { fpl_team_id?: number }; requested_gameweek_id?: number; chip_analysis_meta?: ChipAnalysisMeta } | null | undefined, teamId: number, gameweekId: number | null, now = Date.now()): boolean {
  const timestamp = Date.parse(data?.chip_analysis_meta?.generated_at || '');
  return data?.team?.fpl_team_id === teamId && data?.requested_gameweek_id === gameweekId &&
    data?.chip_analysis_meta?.version === CHIP_ANALYSIS_VERSION && Number.isFinite(timestamp) &&
    timestamp <= now + 30_000 && now - timestamp < TEAM_ANALYSIS_MAX_AGE_MS;
}

// Disabled PR #2 cache version: data?.chip_analysis_meta?.version === 'chips-v2'
