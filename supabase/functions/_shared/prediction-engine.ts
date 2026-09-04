export const MODEL_VERSION = 'adaptive-ensemble-v3.0';

export type Position = 'GKP' | 'DEF' | 'MID' | 'FWD';

export interface EnsembleWeights {
  component: number;
  recentForm: number;
  seasonRate: number;
  officialEstimate: number;
}

export const DEFAULT_ENSEMBLE_WEIGHTS: EnsembleWeights = {
  component: 0.52,
  recentForm: 0.20,
  seasonRate: 0.18,
  officialEstimate: 0.10,
};

export interface TeamStrength {
  id: number;
  short_name: string;
  strength_attack_home?: number | null;
  strength_attack_away?: number | null;
  strength_defence_home?: number | null;
  strength_defence_away?: number | null;
}

export interface ProjectionPlayer {
  id: number;
  web_name: string;
  team_id: number;
  position: Position;
  price: number;
  form?: number | null;
  total_points?: number | null;
  minutes?: number | null;
  starts?: number | null;
  starts_per_90?: number | null;
  goals_scored?: number | null;
  assists?: number | null;
  clean_sheets?: number | null;
  goals_conceded?: number | null;
  bonus?: number | null;
  bps?: number | null;
  saves?: number | null;
  expected_goals?: number | null;
  expected_assists?: number | null;
  expected_goal_involvement?: number | null;
  expected_goals_per_90?: number | null;
  expected_assists_per_90?: number | null;
  expected_goal_involvements_per_90?: number | null;
  points_per_game?: number | null;
  ep_next?: number | null;
  threat?: number | null;
  creativity?: number | null;
  influence?: number | null;
  ict_index?: number | null;
  selected_by_percent?: number | null;
  transfers_in_event?: number | null;
  transfers_out_event?: number | null;
  chance_of_playing_next_round?: number | null;
  status?: string | null;
  news?: string | null;
  penalties_order?: number | null;
  corners_order?: number | null;
  direct_freekicks_order?: number | null;
  teams?: TeamStrength | null;
}

export interface ProjectionFixture {
  opponent: string;
  difficulty: number;
  isHome: boolean;
  opponentAttack: number;
  opponentDefence: number;
}

export interface HistoricalProjectionObservation {
  component: number;
  recentForm: number;
  seasonRate: number;
  officialEstimate: number;
  actual: number;
  previousPrediction?: number;
  weight?: number;
}

export interface CalibrationStats {
  bias: number;
  mae: number;
  samples: number;
  effectiveSamples?: number;
  weights?: EnsembleWeights;
}

export interface ProjectionFactors {
  appearance: number;
  attacking: number;
  cleanSheet: number;
  saves: number;
  bonus: number;
  recentForm: number;
  seasonRate: number;
  officialEstimate: number;
  calibration: number;
  availability: number;
  fixtureCount: number;
  sampleReliability: number;
  ensembleWeights: EnsembleWeights;
  rates: {
    expectedGoals90: number;
    expectedAssists90: number;
    points90: number;
    ict90: number;
  };
  fixtures: Array<{ opponent: string; difficulty: number; venue: 'H' | 'A' }>;
  flags: string[];
}

export interface PlayerProjection {
  player_id: number;
  predicted_points: number;
  predicted_floor: number;
  predicted_ceiling: number;
  expected_minutes: number;
  confidence: number;
  risk_level: 'low' | 'medium' | 'high';
  fixture_difficulty: number | null;
  fixture_count: number;
  form_factor: number;
  model_version: string;
  prediction_factors: ProjectionFactors;
  analysis: string;
}

interface PositionPrior {
  xg90: number;
  xa90: number;
  goal90: number;
  assist90: number;
  points90: number;
  bonus90: number;
  saves90: number;
  cleanSheetRate: number;
  ict90: number;
}

const POSITION_PRIORS: Record<Position, PositionPrior> = {
  GKP: { xg90: 0.005, xa90: 0.005, goal90: 0.002, assist90: 0.004, points90: 3.6, bonus90: 0.16, saves90: 3.0, cleanSheetRate: 0.29, ict90: 2.8 },
  DEF: { xg90: 0.06, xa90: 0.09, goal90: 0.045, assist90: 0.075, points90: 3.6, bonus90: 0.18, saves90: 0, cleanSheetRate: 0.29, ict90: 4.2 },
  MID: { xg90: 0.21, xa90: 0.20, goal90: 0.17, assist90: 0.16, points90: 4.2, bonus90: 0.24, saves90: 0, cleanSheetRate: 0.20, ict90: 7.1 },
  FWD: { xg90: 0.34, xa90: 0.14, goal90: 0.27, assist90: 0.11, points90: 4.3, bonus90: 0.28, saves90: 0, cleanSheetRate: 0, ict90: 7.6 },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const safe = (value: number | null | undefined, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const round = (value: number, digits = 1) => {
  const power = 10 ** digits;
  return Math.round(value * power) / power;
};

function normalizeWeights(weights: EnsembleWeights): EnsembleWeights {
  const nonNegative = {
    component: Math.max(0.001, weights.component),
    recentForm: Math.max(0.001, weights.recentForm),
    seasonRate: Math.max(0.001, weights.seasonRate),
    officialEstimate: Math.max(0.001, weights.officialEstimate),
  };
  const total = Object.values(nonNegative).reduce((sum, value) => sum + value, 0);
  return {
    component: nonNegative.component / total,
    recentForm: nonNegative.recentForm / total,
    seasonRate: nonNegative.seasonRate / total,
    officialEstimate: nonNegative.officialEstimate / total,
  };
}

function predictionFromObservation(observation: HistoricalProjectionObservation, weights: EnsembleWeights): number {
  return observation.component * weights.component +
    observation.recentForm * weights.recentForm +
    observation.seasonRate * weights.seasonRate +
    observation.officialEstimate * weights.officialEstimate;
}

/**
 * Reweights the four ensemble streams using their time-weighted historical MAE.
 * The learned result is deliberately blended back toward the tested defaults,
 * which prevents one noisy gameweek from taking control of future projections.
 */
export function fitAdaptiveWeights(
  observations: HistoricalProjectionObservation[],
  prior: EnsembleWeights = DEFAULT_ENSEMBLE_WEIGHTS,
): EnsembleWeights {
  const usable = observations.filter(observation =>
    [observation.component, observation.recentForm, observation.seasonRate, observation.officialEstimate, observation.actual]
      .every(Number.isFinite));
  if (usable.length < 40) return normalizeWeights(prior);

  const totalWeight = usable.reduce((sum, observation) => sum + Math.max(0.01, observation.weight ?? 1), 0);
  const streamMae = { component: 0, recentForm: 0, seasonRate: 0, officialEstimate: 0 };

  for (const observation of usable) {
    const weight = Math.max(0.01, observation.weight ?? 1);
    streamMae.component += Math.abs(observation.actual - observation.component) * weight;
    streamMae.recentForm += Math.abs(observation.actual - observation.recentForm) * weight;
    streamMae.seasonRate += Math.abs(observation.actual - observation.seasonRate) * weight;
    streamMae.officialEstimate += Math.abs(observation.actual - observation.officialEstimate) * weight;
  }

  const skill = {
    component: prior.component / Math.max(0.8, streamMae.component / totalWeight) ** 1.35,
    recentForm: prior.recentForm / Math.max(0.8, streamMae.recentForm / totalWeight) ** 1.35,
    seasonRate: prior.seasonRate / Math.max(0.8, streamMae.seasonRate / totalWeight) ** 1.35,
    officialEstimate: prior.officialEstimate / Math.max(0.8, streamMae.officialEstimate / totalWeight) ** 1.35,
  };
  const performanceWeights = normalizeWeights(skill);
  const learningShare = clamp((totalWeight - 25) / 220, 0, 0.60);

  return normalizeWeights({
    component: prior.component * (1 - learningShare) + performanceWeights.component * learningShare,
    recentForm: prior.recentForm * (1 - learningShare) + performanceWeights.recentForm * learningShare,
    seasonRate: prior.seasonRate * (1 - learningShare) + performanceWeights.seasonRate * learningShare,
    officialEstimate: prior.officialEstimate * (1 - learningShare) + performanceWeights.officialEstimate * learningShare,
  });
}

export function summarizeCalibration(
  observations: HistoricalProjectionObservation[],
  weights: EnsembleWeights = DEFAULT_ENSEMBLE_WEIGHTS,
): CalibrationStats {
  const usable = observations.filter(observation => Number.isFinite(observation.actual));
  if (!usable.length) return { bias: 0, mae: 2.4, samples: 0, effectiveSamples: 0, weights: normalizeWeights(weights) };

  let weightedError = 0;
  let weightedAbsoluteError = 0;
  let totalWeight = 0;
  for (const observation of usable) {
    const observationWeight = Math.max(0.01, observation.weight ?? 1);
    const hasFeatures = [observation.component, observation.recentForm, observation.seasonRate, observation.officialEstimate].every(Number.isFinite);
    const prediction = hasFeatures ? predictionFromObservation(observation, weights) : safe(observation.previousPrediction);
    const error = observation.actual - prediction;
    weightedError += error * observationWeight;
    weightedAbsoluteError += Math.abs(error) * observationWeight;
    totalWeight += observationWeight;
  }

  return {
    bias: totalWeight ? weightedError / totalWeight : 0,
    mae: totalWeight ? weightedAbsoluteError / totalWeight : 2.4,
    samples: usable.length,
    effectiveSamples: totalWeight,
    weights: normalizeWeights(weights),
  };
}

function availabilityFor(player: ProjectionPlayer): number {
  if (player.chance_of_playing_next_round != null) return clamp(player.chance_of_playing_next_round / 100, 0, 1);
  if (player.status === 'i' || player.status === 'u' || player.status === 's') return 0;
  if (player.status === 'd') return 0.5;
  return 1;
}

function expectedMinutesFor(player: ProjectionPlayer, completedGameweeks: number): number {
  const availability = availabilityFor(player);
  if (availability === 0) return 0;

  const minutes = safe(player.minutes);
  const starts = safe(player.starts);
  const gameweeks = Math.max(1, completedGameweeks);
  const startRate = clamp(starts / gameweeks, 0, 1);
  const historicalMinutes = clamp(minutes / gameweeks, 0, 90);
  const starterRoleMinutes = 12 + 78 * startRate;
  const observedRole = starts > 0
    ? 0.68 * historicalMinutes + 0.32 * starterRoleMinutes
    : historicalMinutes > 0 ? Math.min(38, historicalMinutes) : 7;
  const sampleReliability = clamp(minutes / 720, 0, 1);
  const conservativeFallback = starts > 0 ? starterRoleMinutes : Math.min(25, Math.max(7, historicalMinutes));
  const roleEstimate = sampleReliability * observedRole + (1 - sampleReliability) * conservativeFallback;

  return round(clamp(roleEstimate * availability, 0, 90), 0);
}

function difficultyMultiplier(difficulty: number): number {
  return ({ 1: 1.18, 2: 1.09, 3: 1, 4: 0.91, 5: 0.82 } as Record<number, number>)[clamp(Math.round(difficulty), 1, 5)];
}

function per90(total: number | null | undefined, minutes: number): number {
  return minutes >= 90 ? safe(total) * 90 / minutes : 0;
}

function suppliedOrCalculatedPer90(supplied: number | null | undefined, total: number | null | undefined, minutes: number): number {
  const suppliedRate = safe(supplied);
  return suppliedRate > 0 ? suppliedRate : per90(total, minutes);
}

function stabilizedRate(observedRate: number, minutes: number, priorRate: number, priorMinutes: number): number {
  const evidenceMinutes = clamp(minutes, 0, 4000);
  return (observedRate * evidenceMinutes + priorRate * priorMinutes) / (evidenceMinutes + priorMinutes);
}

function standardDeviation(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

function describeProjection(
  player: ProjectionPlayer,
  fixtures: ProjectionFixture[],
  factors: ProjectionFactors,
  expectedMinutes: number,
  risk: PlayerProjection['risk_level'],
  calibrationSamples: number,
): string {
  if (fixtures.length === 0) return 'Blank gameweek: no scheduled fixture, so the projection is 0.0 points.';
  if (factors.availability === 0) return player.news || 'Unavailable for the selected gameweek.';

  const fixtureLabel = fixtures.map(fixture => `${fixture.opponent} (${fixture.isHome ? 'H' : 'A'}, FDR ${fixture.difficulty})`).join(' + ');
  const drivers: string[] = [];
  if (factors.attacking >= 1.5) drivers.push('stabilized xG/xA involvement');
  if (factors.cleanSheet >= 1.4) drivers.push('clean-sheet potential');
  if (factors.recentForm >= 4.5) drivers.push('recent form');
  if (player.penalties_order === 1) drivers.push('penalty duty');
  if (drivers.length === 0) drivers.push('minutes, underlying data and fixture strength');

  const riskText = risk === 'low' ? 'stable minutes profile' : risk === 'medium' ? 'some minutes or outcome variance' : 'significant availability or rotation risk';
  const learningText = calibrationSamples >= 40 ? 'adaptive weights use scored gameweeks' : 'default weights remain active until more scored gameweeks are available';
  return `${fixtureLabel}. Projection is driven by ${drivers.slice(0, 2).join(' and ')} with ${expectedMinutes} expected minutes; ${riskText}. ${learningText}.`;
}

export function projectPlayer(
  player: ProjectionPlayer,
  fixtures: ProjectionFixture[],
  completedGameweeks: number,
  calibration: CalibrationStats = { bias: 0, mae: 2.4, samples: 0, effectiveSamples: 0, weights: DEFAULT_ENSEMBLE_WEIGHTS },
): PlayerProjection {
  const minutes = safe(player.minutes);
  const expectedMinutes = expectedMinutesFor(player, completedGameweeks);
  const availability = availabilityFor(player);
  const minuteShare = expectedMinutes / 90;
  const fixtureCount = fixtures.length;
  const priors = POSITION_PRIORS[player.position];
  const sampleReliability = clamp(minutes / 900, 0, 1);
  const flags: string[] = [];

  if (fixtureCount === 0) flags.push('blank-gameweek');
  if (fixtureCount > 1) flags.push('double-gameweek');
  if (expectedMinutes < 55 && availability > 0) flags.push('minutes-risk');
  if (availability < 1) flags.push('availability-risk');
  if (minutes < 270) flags.push('small-sample');
  if (player.penalties_order === 1) flags.push('penalties');
  if (player.corners_order === 1 || player.direct_freekicks_order === 1) flags.push('set-pieces');
  if (safe(player.transfers_out_event) > safe(player.transfers_in_event) * 1.5 && safe(player.transfers_out_event) > 5000) flags.push('market-warning');

  const rawXg90 = suppliedOrCalculatedPer90(player.expected_goals_per_90, player.expected_goals, minutes);
  const rawXa90 = suppliedOrCalculatedPer90(player.expected_assists_per_90, player.expected_assists, minutes);
  const expectedGoals90 = stabilizedRate(rawXg90, minutes, priors.xg90, 540);
  const expectedAssists90 = stabilizedRate(rawXa90, minutes, priors.xa90, 540);
  const observedGoals90 = stabilizedRate(per90(player.goals_scored, minutes), minutes, priors.goal90, 900);
  const observedAssists90 = stabilizedRate(per90(player.assists, minutes), minutes, priors.assist90, 900);
  const goalRate90 = 0.78 * expectedGoals90 + 0.22 * observedGoals90;
  const assistRate90 = 0.78 * expectedAssists90 + 0.22 * observedAssists90;
  const rawPoints90 = minutes >= 90 ? safe(player.total_points) * 90 / minutes : safe(player.points_per_game, priors.points90);
  const points90 = stabilizedRate(rawPoints90, minutes, priors.points90, 540);
  const bonus90 = stabilizedRate(per90(player.bonus, minutes), minutes, priors.bonus90, 720);
  const bps90 = stabilizedRate(per90(player.bps, minutes), minutes, 16, 540);
  const saves90 = player.position === 'GKP' ? stabilizedRate(per90(player.saves, minutes), minutes, priors.saves90, 360) : 0;
  const cleanSheetRate = stabilizedRate(per90(player.clean_sheets, minutes), minutes, priors.cleanSheetRate, 720);
  const ict90 = stabilizedRate(per90(player.ict_index, minutes), minutes, priors.ict90, 540);
  const seasonReference = safe(player.points_per_game, priors.points90);
  const recentFormRaw = safe(player.form, seasonReference);
  const recentForm = sampleReliability * recentFormRaw + (1 - sampleReliability) * seasonReference;
  const officialReported = safe(player.ep_next);
  const goalPoints = ({ GKP: 6, DEF: 6, MID: 5, FWD: 4 } as Record<Position, number>)[player.position];
  const cleanSheetPoints = ({ GKP: 4, DEF: 4, MID: 1, FWD: 0 } as Record<Position, number>)[player.position];

  let appearance = 0;
  let attacking = 0;
  let cleanSheet = 0;
  let savePoints = 0;
  let bonus = 0;
  let recentFormTotal = 0;
  let seasonRate = 0;

  for (const fixture of fixtures) {
    const team = player.teams;
    const teamAttack = safe(fixture.isHome ? team?.strength_attack_home : team?.strength_attack_away, 1100);
    const teamDefence = safe(fixture.isHome ? team?.strength_defence_home : team?.strength_defence_away, 1100);
    const attackStrength = clamp(teamAttack / Math.max(850, fixture.opponentDefence), 0.76, 1.28);
    const defenceStrength = clamp(teamDefence / Math.max(850, fixture.opponentAttack), 0.76, 1.28);
    const homeAttack = fixture.isHome ? 1.06 : 0.95;
    const homeDefence = fixture.isHome ? 1.07 : 0.94;
    const fdrMultiplier = difficultyMultiplier(fixture.difficulty);

    const appearanceProbability = clamp(expectedMinutes / 25, 0, 1);
    const sixtyProbability = clamp((expectedMinutes - 35) / 30, 0, 1);
    const fixtureAppearance = appearanceProbability + sixtyProbability;
    const setPieceBoost = player.penalties_order === 1 ? 1.10 : player.corners_order === 1 || player.direct_freekicks_order === 1 ? 1.03 : 1;
    const underlyingLift = clamp(1 + ((ict90 - priors.ict90) / Math.max(2, priors.ict90)) * 0.035, 0.94, 1.06);
    const fixtureAttack = (goalRate90 * goalPoints + assistRate90 * 3) * minuteShare * attackStrength * homeAttack * fdrMultiplier * setPieceBoost * underlyingLift;
    const baseCleanSheetProbability = ({ 1: 0.42, 2: 0.35, 3: 0.28, 4: 0.21, 5: 0.14 } as Record<number, number>)[clamp(Math.round(fixture.difficulty), 1, 5)];
    const fixtureBasedCleanSheet = baseCleanSheetProbability * defenceStrength * homeDefence;
    const cleanSheetProbability = clamp(fixtureBasedCleanSheet * 0.82 + cleanSheetRate * 0.18, 0.07, 0.56);
    const fixtureCleanSheet = cleanSheetPoints * cleanSheetProbability * sixtyProbability;
    const fixtureSaves = player.position === 'GKP' ? clamp(saves90 / 3, 0, 2) * minuteShare : 0;
    const bonusSignal = 0.72 * bonus90 + 0.28 * clamp(bps90 / 28, 0, 1.3);
    const fixtureBonus = clamp(bonusSignal, 0, 1.5) * minuteShare * (0.88 + fdrMultiplier * 0.12);
    const fixtureForm = clamp(recentForm, 0, 14) * minuteShare * (0.91 + fdrMultiplier * 0.09);
    const fixtureSeason = clamp(points90, 0, 12) * minuteShare * (0.93 + fdrMultiplier * 0.07);

    appearance += fixtureAppearance;
    attacking += fixtureAttack;
    cleanSheet += fixtureCleanSheet;
    savePoints += fixtureSaves;
    bonus += fixtureBonus;
    recentFormTotal += fixtureForm;
    seasonRate += fixtureSeason;
  }

  const componentTotal = appearance + attacking + cleanSheet + savePoints + bonus;
  // ep_next is event-level, so multiplying it by the fixture count would double-count DGWs.
  const officialTotal = officialReported > 0 ? clamp(officialReported, 0, fixtureCount > 1 ? 25 : 15) : recentFormTotal * 0.55 + seasonRate * 0.45;
  const ensembleWeights = normalizeWeights(calibration.weights || DEFAULT_ENSEMBLE_WEIGHTS);
  const rawPrediction = fixtureCount === 0 || availability === 0
    ? 0
    : componentTotal * ensembleWeights.component + recentFormTotal * ensembleWeights.recentForm + seasonRate * ensembleWeights.seasonRate + officialTotal * ensembleWeights.officialEstimate;
  const effectiveSamples = calibration.effectiveSamples ?? calibration.samples;
  const calibrationWeight = clamp(effectiveSamples / 100, 0, 0.40);
  const calibrationAdjustment = clamp(calibration.bias, -1, 1) * calibrationWeight * fixtureCount;
  const predicted = clamp(rawPrediction + calibrationAdjustment, 0, fixtureCount > 1 ? 30 : 18);

  const ensembleSpread = standardDeviation([componentTotal, recentFormTotal, seasonRate, officialTotal]);
  const rotationPenalty = (1 - minuteShare) * 24;
  const availabilityPenalty = (1 - availability) * 30;
  const historyBonus = clamp(effectiveSamples / 18, 0, 10);
  const dataPenalty = minutes < 270 ? 12 : minutes < 720 ? 5 : 0;
  const confidence = fixtureCount === 0 ? 96 : Math.round(clamp(87 - rotationPenalty - availabilityPenalty - ensembleSpread * 2.6 - dataPenalty + historyBonus, 28, 94));
  const uncertainty = Math.max(1.35, calibration.mae * 0.68 + ensembleSpread * 0.48 + (1 - minuteShare) * 2.6 + (1 - availability) * 3);
  const floor = fixtureCount === 0 ? 0 : clamp(predicted - uncertainty, 0, predicted);
  const ceiling = fixtureCount === 0 ? 0 : clamp(predicted + uncertainty * 1.7, predicted, fixtureCount > 1 ? 32 : 20);
  const risk: PlayerProjection['risk_level'] = availability < 0.75 || expectedMinutes < 45 || confidence < 50 ? 'high' : expectedMinutes < 70 || confidence < 70 ? 'medium' : 'low';

  const factors: ProjectionFactors = {
    appearance: round(appearance), attacking: round(attacking), cleanSheet: round(cleanSheet), saves: round(savePoints), bonus: round(bonus),
    recentForm: round(recentFormTotal), seasonRate: round(seasonRate), officialEstimate: round(officialTotal), calibration: round(calibrationAdjustment),
    availability: round(availability * 100, 0), fixtureCount, sampleReliability: round(sampleReliability * 100, 0),
    ensembleWeights: {
      component: round(ensembleWeights.component, 3), recentForm: round(ensembleWeights.recentForm, 3),
      seasonRate: round(ensembleWeights.seasonRate, 3), officialEstimate: round(ensembleWeights.officialEstimate, 3),
    },
    rates: { expectedGoals90: round(expectedGoals90, 3), expectedAssists90: round(expectedAssists90, 3), points90: round(points90, 2), ict90: round(ict90, 2) },
    fixtures: fixtures.map(fixture => ({ opponent: fixture.opponent, difficulty: fixture.difficulty, venue: fixture.isHome ? 'H' : 'A' })),
    flags,
  };

  return {
    player_id: player.id,
    predicted_points: round(predicted),
    predicted_floor: round(floor),
    predicted_ceiling: round(ceiling),
    expected_minutes: expectedMinutes,
    confidence,
    risk_level: risk,
    fixture_difficulty: fixtureCount > 0 ? round(fixtures.reduce((sum, fixture) => sum + fixture.difficulty, 0) / fixtureCount, 0) : null,
    fixture_count: fixtureCount,
    form_factor: round(clamp(recentForm / 10, 0, 1), 2),
    model_version: MODEL_VERSION,
    prediction_factors: factors,
    analysis: describeProjection(player, fixtures, factors, expectedMinutes, risk, calibration.samples),
  };
}

export function selectOptimizedSquad(players: Array<ProjectionPlayer & PlayerProjection>) {
  const quotas: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
  const candidates = players.filter(player => player.price > 0 && player.team_id != null);
  const squad: Array<ProjectionPlayer & PlayerProjection> = [];
  const teamCounts = new Map<number, number>();

  const canAdd = (player: ProjectionPlayer) => (teamCounts.get(player.team_id) || 0) < 3;
  const add = (player: ProjectionPlayer & PlayerProjection) => {
    squad.push(player);
    teamCounts.set(player.team_id, (teamCounts.get(player.team_id) || 0) + 1);
  };

  for (const position of Object.keys(quotas) as Position[]) {
    const pool = candidates.filter(player => player.position === position).sort((a, b) => a.price - b.price || b.predicted_points - a.predicted_points);
    for (const player of pool) {
      if (squad.filter(item => item.position === position).length >= quotas[position]) break;
      if (canAdd(player)) add(player);
    }
  }

  if (squad.length !== 15) return [];

  let totalCost = squad.reduce((sum, player) => sum + player.price, 0);
  for (let iteration = 0; iteration < 100; iteration++) {
    let bestSwap: { outgoing: typeof squad[number]; incoming: typeof squad[number]; gain: number } | null = null;
    for (const outgoing of squad) {
      for (const incoming of candidates) {
        if (incoming.position !== outgoing.position || squad.some(player => player.id === incoming.id)) continue;
        if (totalCost - outgoing.price + incoming.price > 100) continue;
        const incomingTeamCount = (teamCounts.get(incoming.team_id) || 0) - (incoming.team_id === outgoing.team_id ? 1 : 0);
        if (incomingTeamCount >= 3) continue;
        const gain = incoming.predicted_points - outgoing.predicted_points;
        if (gain > 0.05 && (!bestSwap || gain > bestSwap.gain || (gain === bestSwap.gain && incoming.price < bestSwap.incoming.price))) bestSwap = { outgoing, incoming, gain };
      }
    }
    if (!bestSwap) break;
    const index = squad.findIndex(player => player.id === bestSwap!.outgoing.id);
    squad[index] = bestSwap.incoming;
    totalCost = totalCost - bestSwap.outgoing.price + bestSwap.incoming.price;
    teamCounts.set(bestSwap.outgoing.team_id, (teamCounts.get(bestSwap.outgoing.team_id) || 1) - 1);
    teamCounts.set(bestSwap.incoming.team_id, (teamCounts.get(bestSwap.incoming.team_id) || 0) + 1);
  }

  return squad;
}

export function selectStartingXI(squad: Array<ProjectionPlayer & PlayerProjection>) {
  const formations = [
    { DEF: 3, MID: 4, FWD: 3 }, { DEF: 3, MID: 5, FWD: 2 }, { DEF: 4, MID: 3, FWD: 3 }, { DEF: 4, MID: 4, FWD: 2 },
    { DEF: 4, MID: 5, FWD: 1 }, { DEF: 5, MID: 2, FWD: 3 }, { DEF: 5, MID: 3, FWD: 2 }, { DEF: 5, MID: 4, FWD: 1 },
  ];
  const byPosition = (position: Position) => squad.filter(player => player.position === position).sort((a, b) => b.predicted_points - a.predicted_points);
  const goalkeeper = byPosition('GKP')[0];
  const options = formations.map(formation => {
    const players = [goalkeeper, ...byPosition('DEF').slice(0, formation.DEF), ...byPosition('MID').slice(0, formation.MID), ...byPosition('FWD').slice(0, formation.FWD)]
      .filter(Boolean) as Array<ProjectionPlayer & PlayerProjection>;
    return { formation: `${formation.DEF}-${formation.MID}-${formation.FWD}`, players, total: players.reduce((sum, player) => sum + player.predicted_points, 0) };
  }).filter(option => option.players.length === 11);
  return options.sort((a, b) => b.total - a.total)[0] || { formation: '4-4-2', players: [], total: 0 };
}
