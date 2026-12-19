import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Zap, Shield, Users2, Star, AlertCircle, Clock3, type LucideIcon } from 'lucide-react';
import type { ChipAnalysisItem, ChipAnalysisMeta, ChipCandidate, ChipName } from '../../supabase/functions/_shared/chip-analysis';
import { TEAM_ANALYSIS_MAX_AGE_MS } from '@/lib/team-analysis';

interface ChipAnalysisProps {
  chips: ChipAnalysisItem[];
  metadata?: ChipAnalysisMeta;
  isLoading: boolean;
  isStale?: boolean;
}

const chipConfig: Record<ChipName, { icon: LucideIcon; label: string }> = {
  wildcard: { icon: Zap, label: 'Wildcard' },
  freehit: { icon: Shield, label: 'Free Hit' },
  bboost: { icon: Users2, label: 'Bench Boost' },
  triple_captain: { icon: Star, label: 'Triple Captain' },
};
const stateLabels = { available: 'Available', used: 'Used in this window', active: 'Already active', blocked: 'Unavailable this GW', unknown: 'Unverified' };
const recommendationLabels = { use: 'Recommended now', consider: 'Compare options', save: 'Save', unavailable: 'Unavailable', insufficient_data: 'More data needed' };

function Candidate({ player, label }: { player: ChipCandidate; label: string }) {
  return (
    <div className="rounded-lg border border-border bg-background/50 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm">{player.name} <span className="font-normal text-muted-foreground">({player.team})</span></strong>
        <span className="font-mono text-sm">{player.points.toFixed(1)} base xPts</span>
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        TC total {player.captain_total.toFixed(1)} · Extra over normal captaincy +{player.extra_points.toFixed(1)}
        <br />{player.expected_minutes ?? 'Unknown'} expected minutes · {player.fixture_count} fixture(s) · Confidence {player.confidence ?? 'unknown'}/100
        {player.floor !== null && player.ceiling !== null && <><br />Base forecast range {player.floor.toFixed(1)}–{player.ceiling.toFixed(1)}</>}
      </p>
    </div>
  );
}

export function ChipAnalysis({ chips, metadata, isLoading, isStale = false }: ChipAnalysisProps) {
  if (isLoading) return (
    <Card aria-busy="true" aria-label="Refreshing chip analysis">
      <CardHeader><Skeleton className="h-6 w-40" /><Skeleton className="h-4 w-64" /></CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-48 w-full" />)}</CardContent>
    </Card>
  );
  const outdated = !metadata || metadata.version !== 'chips-v2' ||
    !Number.isFinite(Date.parse(metadata.generated_at)) || Date.now() - Date.parse(metadata.generated_at) >= TEAM_ANALYSIS_MAX_AGE_MS || isStale;
  const deadlinePassed = !!metadata?.deadline_time && Date.parse(metadata.deadline_time) <= Date.now();
  const recommended = !outdated && !deadlinePassed && chips.find(c => c.chip_name === metadata?.recommended_chip && c.recommendation === 'use' && c.availability?.state === 'available');
  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Zap className="h-5 w-5 text-primary" />Chip Analysis</CardTitle>
        <CardDescription>Projected gains, timing and availability. These are estimates, not success probabilities.</CardDescription>
        {metadata && <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span>GW{metadata.target_gameweek} · Public squad GW{metadata.source_picks_gameweek}</span>
          <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />Calculated {new Date(metadata.generated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </div>}
      </CardHeader>
      <CardContent className="space-y-4">
        {outdated ? <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">Fresh chip analysis is needed. Select Refresh analysis; previous recommendations are hidden.</p> : <>
          {deadlinePassed && <p role="status" className="rounded-lg border border-border p-3 text-sm text-muted-foreground">This gameweek is locked. Select an upcoming gameweek to plan chip use.</p>}
          {metadata?.warnings.length > 0 && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
            <ul className="list-disc space-y-1 pl-4">{metadata.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
          </div>}
          {recommended && <div className="rounded-lg border border-primary/30 bg-primary/10 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-primary"><AlertCircle className="h-4 w-4" />Recommended this gameweek: {chipConfig[recommended.chip_name].label}</p>
            <p className="mt-2 text-sm">{recommended.analysis}</p>
            <p className="mt-2 text-xs text-muted-foreground">Only one chip can be played per gameweek. Confirm your squad and chip activation on FPL.</p>
          </div>}
          <div className="grid gap-4 xl:grid-cols-2">
            {(Object.entries(chipConfig) as Array<[ChipName, typeof chipConfig[ChipName]]>).map(([name, config]) => {
              const chip = chips.find(c => c.chip_name === name);
              const Icon = config.icon;
              return <section key={name} className="min-w-0 rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-semibold"><Icon className="h-5 w-5 text-primary" />{config.label}</h3>
                  <Badge variant="outline">{chip?.availability ? stateLabels[chip.availability.state] : 'Unverified'}</Badge>
                </div>
                {!chip ? <p className="mt-3 text-sm text-muted-foreground">No current analysis is available. Refresh to check this chip.</p> : <>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">{chip.availability.reason}</p>
                  {chip.availability.window_start !== null && <p className="text-xs text-muted-foreground">Usage window: GW{chip.availability.window_start}–{chip.availability.window_end}</p>}
                  {!deadlinePassed && <Badge variant={chip.recommendation === 'use' ? 'default' : 'secondary'} className="mt-3">{recommendationLabels[chip.recommendation]}</Badge>}
                  {chip.expected_gain !== null && <div className="my-3">
                    <strong className="font-mono text-2xl">+{chip.expected_gain.toFixed(1)} <span className="text-sm font-normal">xPts</span></strong>
                    <p className="text-xs text-muted-foreground">{chip.gain_label}</p>
                  </div>}
                  {chip.analysis !== chip.availability.reason && <p className="mt-3 text-sm leading-6">{chip.analysis}</p>}
                  {chip.reasons.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-4 text-xs leading-5 text-muted-foreground">{chip.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
                  {chip.best_candidate && <div className="mt-3"><Candidate label="Best eligible TC in your starting XI" player={chip.best_candidate} /></div>}
                  {chip.best_overall_candidate && <div className="mt-3"><Candidate label="Best eligible TC across all FPL players, including yours" player={chip.best_overall_candidate} /></div>}
                  {chip.best_future_gameweek && <p className="mt-3 text-xs text-muted-foreground">Timing comparison: GW{chip.best_future_gameweek}. Future fixtures and availability can change.</p>}
                  {chip.warnings.length > 0 && <ul className="mt-3 list-disc space-y-1 rounded-lg bg-muted/50 p-3 pl-7 text-xs leading-5 text-muted-foreground">{chip.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
                </>}
              </section>;
            })}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">Chip forecasts use a fresh official player and fixture snapshot with the ensemble’s default weights. They may differ from saved, calibrated dashboard projections. Future forecasts use current form and availability assumptions.</p>
        </>}
      </CardContent>
    </Card>
  );
}
