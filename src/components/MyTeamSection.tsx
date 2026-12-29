import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserTeam, useAnalyzeUserTeam, useDeleteUserTeam, useTeamAnalysis } from '@/hooks/useUserTeam';
import { matchesTeamAnalysis } from '@/lib/team-analysis';
import { useOptimalTeam, useGameweeks } from '@/hooks/useFPLData';
import { TransferSuggestions } from './TransferSuggestions';
import { ChipAnalysis } from './ChipAnalysis';
import { TeamComparison } from './TeamComparison';
import { TeamSimulator } from './TeamSimulator';
import { GameweekHistoryTable, type GameweekHistoryRow } from './GameweekHistoryTable';
import { ShareTeamButton } from './ShareTeamButton';
import { SmartTeamAnalyzer } from './SmartTeamAnalyzer';
import { RiskProfileSelector, useRiskProfile } from './RiskProfileSelector';
import {
  UserCircle,
  Download,
  TrendingUp,
  Trophy,
  Coins,
  ArrowLeftRight,
  Loader2,
  Sparkles,
  Users
} from 'lucide-react';

interface MyTeamSectionProps {
  gameweekId: number | null;
}

type AnyAnalysis = any;

export function MyTeamSection({ gameweekId }: MyTeamSectionProps) {
  const [fplId, setFplId] = useState('');
  const [showOptimized, setShowOptimized] = useState(false);
  const teamContainerRef = useRef<HTMLDivElement>(null);
  const [riskProfile, setRiskProfile] = useRiskProfile();
  const { data: userTeam, isLoading: loadingTeam } = useUserTeam();
  const { data: optimalTeam } = useOptimalTeam(gameweekId);
  const { data: gameweeks } = useGameweeks();

  const analyzeTeam = useAnalyzeUserTeam();
  const deleteTeam = useDeleteUserTeam();

  const teamAnalysis = useTeamAnalysis(userTeam?.user_id ?? null, userTeam?.fpl_team_id ?? null, gameweekId);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleImportTeam = () => {
    const teamId = parseInt(fplId.trim());
    if (isNaN(teamId) || teamId <= 0) {
      return;
    }
    analyzeTeam.mutate({ fpl_team_id: teamId, gameweek_id: gameweekId });
  };

  const handleRefreshAnalysis = () => {
    if (userTeam?.fpl_team_id) {
      void teamAnalysis.refetch();
    }
  };

  const handleChangeTeam = () => {
    if (userTeam?.id) {
      deleteTeam.mutate(userTeam.id);
    }
  };

  const isAnalyzing = analyzeTeam.isPending || deleteTeam.isPending || teamAnalysis.isFetching;
  // Never show a previous team's/GW's mutation result or unversioned localStorage cache.
  const analysisData: AnyAnalysis | null = userTeam && matchesTeamAnalysis(teamAnalysis.data, userTeam.fpl_team_id, gameweekId, now)
    ? teamAnalysis.data : null;
  const hasAnalysis = !!analysisData;

  const teamComparison = useMemo(() => {
    if (!analysisData) return null;

    const playerPreds = (analysisData.player_predictions || {}) as Record<string, unknown>;

    const getPred = (id: number) => {
      const v = (playerPreds[String(id)] ?? (playerPreds as any)[id]);
      return typeof v === 'number' ? v : Number(v ?? 0);
    };

    const startingXI =
      Array.isArray(analysisData.starting_xi) && analysisData.starting_xi.length === 11
        ? (analysisData.starting_xi as number[])
        : null;

    const currentPredicted = startingXI
      ? startingXI.reduce((sum, id) => sum + getPred(id), 0)
      : (typeof analysisData.team_comparison?.current_predicted_points === 'number'
        ? Number(analysisData.team_comparison.current_predicted_points)
        : null);

    const optimalPredicted = typeof optimalTeam?.total_predicted_points === 'number'
      ? Number(optimalTeam.total_predicted_points)
      : (typeof analysisData.team_comparison?.optimal_potential_points === 'number'
        ? Number(analysisData.team_comparison.optimal_potential_points)
        : null);

    if (typeof currentPredicted !== 'number' || typeof optimalPredicted !== 'number') {
      return analysisData.team_comparison ?? null;
    }

    return {
      current_predicted_points: currentPredicted,
      optimal_potential_points: optimalPredicted,
      performance_diff: optimalPredicted - currentPredicted,
    };
  }, [analysisData, optimalTeam]);

  if (loadingTeam) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  // No team imported yet
  if (!userTeam) {
    return (
      <Card className="border-dashed border-2 border-border bg-card/50">
        <CardHeader className="text-center pb-4">
          <div className="w-16 h-16 rounded-full gradient-primary mx-auto mb-4 flex items-center justify-center">
            <UserCircle className="w-8 h-8 text-primary-foreground" />
          </div>
          <CardTitle className="text-2xl">Import Your FPL Team</CardTitle>
          <CardDescription className="max-w-md mx-auto">
            Enter your FPL Team ID to analyze your team, get transfer suggestions, and compare against the optimal prediction.
          </CardDescription>
        </CardHeader>
        <CardContent className="max-w-md mx-auto space-y-4">
          <div className="flex gap-2">
            <Input
              type="text"
              placeholder="Enter your FPL Team ID"
              value={fplId}
              onChange={(e) => setFplId(e.target.value)}
              className="flex-1"
            />
            <Button
              onClick={handleImportTeam}
              disabled={isAnalyzing || !fplId.trim()}
              className="gap-2"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Importing...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  Import
                </>
              )}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground text-center">
            Find your Team ID in the FPL website URL when viewing your team:
            <br />
            <code className="bg-muted px-1 rounded">fantasy.premierleague.com/entry/<strong>YOUR_ID</strong>/event/...</code>
          </p>
        </CardContent>
      </Card>
    );
  }

  // Team already imported - show analysis

  return (
    <div className="space-y-3">
      {/* Team Header */}
      <Card className="edge-team-summary">
        <CardContent className="p-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <div className="edge-team-badge">
                <Trophy className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-bold leading-none normal-case">{userTeam.team_name}</h2>
                <p className="mt-1 font-mono text-[9px] text-muted-foreground">FPL ID {userTeam.fpl_team_id}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Badge variant="secondary" className="gap-1 px-2 py-1 font-mono text-[9px] font-normal">
                Rank <strong>{userTeam.overall_rank?.toLocaleString() || 'N/A'}</strong>
              </Badge>
              <Badge variant="secondary" className="gap-1 px-2 py-1 font-mono text-[9px] font-normal">
                Points <strong>{userTeam.overall_points || 0}</strong>
              </Badge>
              <Badge variant="secondary" className="gap-1 px-2 py-1 font-mono text-[9px] font-normal">
                Bank <strong>£{(userTeam.bank || 0).toFixed(1)}m</strong>
              </Badge>
              <Badge variant="outline" className="border-primary px-2 py-1 font-mono text-[9px] text-primary">
                {userTeam.free_transfers ?? 'Unknown'} FT
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={handleRefreshAnalysis} disabled={isAnalyzing} className="edge-action gap-2">
          {isAnalyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <TrendingUp className="h-3.5 w-3.5" />}
          {isAnalyzing ? 'Analyzing...' : 'Refresh analysis'}
        </Button>
        <Button variant="outline" size="sm" onClick={handleChangeTeam} disabled={isAnalyzing} className="edge-action gap-2">
          <ArrowLeftRight className="h-3.5 w-3.5" />
          Change team
        </Button>
        <ShareTeamButton
          teamName={userTeam.team_name || 'My FPL Team'}
          points={userTeam.overall_points || undefined}
          rank={userTeam.overall_rank || undefined}
          gameweek={gameweeks?.find(gw => gw.id === gameweekId)?.name}
          containerRef={teamContainerRef}
        />
      </div>

      {/* Loading state */}
      {teamAnalysis.isError && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          Analysis could not be refreshed. {teamAnalysis.error instanceof Error ? teamAnalysis.error.message : 'Please try again.'}
          <Button variant="outline" size="sm" className="ml-3" onClick={handleRefreshAnalysis}>Retry analysis</Button>
        </div>
      )}
      {!hasAnalysis && !isAnalyzing && !teamAnalysis.isError && userTeam && (
        <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Fresh analysis is required for this team and gameweek. Select Refresh analysis.</p>
      )}
      {isAnalyzing && !hasAnalysis && (
        <div className="space-y-6">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {/* Analysis results */}
      {hasAnalysis && (
        <>
          {/* Team Display Toggle */}
          <div className="flex justify-end gap-1.5">
            <Button variant={!showOptimized ? 'default' : 'outline'} size="sm" onClick={() => setShowOptimized(false)} className="edge-action gap-1.5">
              <Users className="h-3.5 w-3.5" /> Current
            </Button>
            <Button variant={showOptimized ? 'default' : 'outline'} size="sm" onClick={() => setShowOptimized(true)} className="edge-action gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> Optimization
            </Button>
          </div>

          {/* Team Simulator with Transfer/Sub capabilities */}
          <div ref={teamContainerRef}>
            <TeamSimulator
              players={analysisData.user_players || []}
              captainId={userTeam.captain_id}
              viceCaptainId={userTeam.vice_captain_id}
              initialStartingXI={analysisData.starting_xi || undefined}
              suggestedLineup={showOptimized ? (analysisData.suggested_lineup || []) : undefined}
              predictions={new Map(Object.entries(analysisData.player_predictions || {}).map(([k, v]) => [parseInt(k), v as number]))}
              showOptimized={showOptimized}
              bank={userTeam.bank || 0}
            />
          </div>

          <div className="mt-5 space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <RiskProfileSelector value={riskProfile} onChange={setRiskProfile} />
              <SmartTeamAnalyzer
                players={analysisData.user_players || []}
                predictions={new Map(Object.entries(analysisData.player_predictions || {}).map(([k, v]) => [parseInt(k), v as number]))}
                captainId={userTeam.captain_id}
              />
            </div>

            {teamComparison && <TeamComparison comparison={teamComparison} />}

            <TransferSuggestions suggestions={analysisData.transfers || []} freeTransfers={userTeam.free_transfers || 1} isLoading={isAnalyzing} />

            <ChipAnalysis
              chips={analysisData.chip_analysis || []}
              chipsAvailable={userTeam.chips_available as string[] || []}
              isLoading={isAnalyzing}
            />

            {Array.isArray(analysisData.gameweek_history) && analysisData.gameweek_history.length > 0 && (
              <GameweekHistoryTable history={analysisData.gameweek_history as GameweekHistoryRow[]} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Disabled PR #2 chip props: metadata={analysisData.chip_analysis_meta}, isStale={teamAnalysis.isError}
