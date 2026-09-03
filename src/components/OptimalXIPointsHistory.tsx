import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { BarChart3, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { useAllOptimalTeams } from '@/hooks/usePredictionHistory';
import { getSeasonKey, getSeasonOptions } from '@/lib/season';

export function OptimalXIPointsHistory() {
  const { data: optimalTeams, isLoading } = useAllOptimalTeams();
  const [season, setSeason] = useState<string | null>(null);

  const seasons = useMemo(() => getSeasonOptions(optimalTeams || []), [optimalTeams]);
  const activeSeason = season && seasons.includes(season) ? season : seasons[0];

  const rows = useMemo(
    () =>
      (optimalTeams || [])
        .filter(r => getSeasonKey(r.created_at) === activeSeason)
        .sort((a, b) => b.gameweek_id - a.gameweek_id),
    [optimalTeams, activeSeason],
  );

  if (isLoading) {
    return <Skeleton className="h-64 rounded-xl" />;
  }

  if (!optimalTeams || optimalTeams.length === 0) {
    return null;
  }

  const scored = rows.filter(r => r.actual_points !== null);

  const totalPredicted = rows.reduce((sum, r) => sum + (r.total_predicted_points || 0), 0);
  const totalActual = scored.reduce((sum, r) => sum + (r.actual_points || 0), 0);
  const avgAccuracy = scored.length
    ? scored.reduce((sum, r) => sum + (r.accuracy_percentage || 0), 0) / scored.length
    : null;

  const diffBadge = (actual: number | null, predicted: number | null) => {
    if (actual === null || predicted === null) {
      return <Badge variant="secondary" className="text-xs">Pending</Badge>;
    }
    const diff = actual - predicted;
    if (diff > 0.5) {
      return (
        <Badge className="bg-green-500/20 text-green-400 border-green-500/30 gap-1 text-xs">
          <TrendingUp className="w-3 h-3" />+{diff.toFixed(1)}
        </Badge>
      );
    }
    if (diff < -0.5) {
      return (
        <Badge className="bg-red-500/20 text-red-400 border-red-500/30 gap-1 text-xs">
          <TrendingDown className="w-3 h-3" />{diff.toFixed(1)}
        </Badge>
      );
    }
    return (
      <Badge variant="secondary" className="gap-1 text-xs">
        <Minus className="w-3 h-3" />{diff.toFixed(1)}
      </Badge>
    );
  };

  return (
    <Card className="glass border-border">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-primary" />
            Optimized XI Points by Gameweek
          </CardTitle>
          <CardDescription>
            Predicted vs actual points scored by the optimized starting XI in each gameweek
          </CardDescription>
        </div>
        <Select value={activeSeason} onValueChange={setSeason}>
          <SelectTrigger className="w-full sm:w-[170px] bg-card border-border">
            <SelectValue placeholder="Season" />
          </SelectTrigger>
          <SelectContent className="bg-card border-border">
            {seasons.map(s => (
              <SelectItem key={s} value={s}>{`${s} season`}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-3 rounded-lg bg-muted/40">
            <p className="text-xs text-muted-foreground">Gameweeks</p>
            <p className="text-xl font-bold">{rows.length}</p>
          </div>
          <div className="p-3 rounded-lg bg-muted/40">
            <p className="text-xs text-muted-foreground">Total Predicted</p>
            <p className="text-xl font-bold text-primary">{totalPredicted.toFixed(1)}</p>
          </div>
          <div className="p-3 rounded-lg bg-muted/40">
            <p className="text-xs text-muted-foreground">Total Actual</p>
            <p className="text-xl font-bold">{scored.length ? totalActual.toFixed(0) : '—'}</p>
          </div>
          <div className="p-3 rounded-lg bg-muted/40">
            <p className="text-xs text-muted-foreground">Avg Accuracy</p>
            <p className="text-xl font-bold">{avgAccuracy !== null ? `${avgAccuracy.toFixed(1)}%` : '—'}</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>GW</TableHead>
                <TableHead>Formation</TableHead>
                <TableHead className="text-right">Predicted</TableHead>
                <TableHead className="text-right">Actual</TableHead>
                <TableHead className="text-right">Diff</TableHead>
                <TableHead className="text-right">Accuracy</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-sm text-muted-foreground">
                    No optimized XI data for this season yet.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map(row => (
                  <TableRow key={row.id}>
                    <TableCell className="font-semibold">GW{row.gameweek_id}</TableCell>
                    <TableCell className="text-muted-foreground">{row.formation}</TableCell>
                    <TableCell className="text-right text-primary font-medium">
                      {row.total_predicted_points?.toFixed(1) ?? '—'}
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {row.actual_points !== null ? row.actual_points.toFixed(0) : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {diffBadge(row.actual_points, row.total_predicted_points)}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.accuracy_percentage !== null ? `${row.accuracy_percentage.toFixed(1)}%` : '—'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
