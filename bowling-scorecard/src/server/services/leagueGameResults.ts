import { LeagueGamePointKind, Prisma } from '@prisma/client';

export const LEAGUE_RESULT_CALCULATION_VERSION = 1;

type LeagueScoreInput = {
  id: string;
  gameIndex: number;
  isEstimate: boolean;
  teamId: string | null;
  playerId: string | null;
  totalScore: number | null;
  tenthFrame: Prisma.JsonValue | null;
};

type LeagueImageInput = {
  id: string;
  tenantId: string;
  isLeagueGame: boolean;
  teamId: string | null;
  opponentTeamId: string | null;
  scores: LeagueScoreInput[];
};

type CalculatedPoint = {
  pointIndex: number;
  kind: LeagueGamePointKind;
  rank: number | null;
  teamScore: number;
  opponentScore: number;
  teamPoints: number;
  opponentPoints: number;
  teamBowlingScoreId: string | null;
  opponentBowlingScoreId: string | null;
  teamPlayerId: string | null;
  opponentPlayerId: string | null;
};

export type CalculatedLeagueGameResult = {
  storedImageId: string;
  tenantId: string;
  teamId: string;
  opponentTeamId: string;
  teamScore: number;
  opponentScore: number;
  teamPoints: number;
  opponentPoints: number;
  points: CalculatedPoint[];
};

export async function lockLeagueGameSource(
  tx: Prisma.TransactionClient,
  storedImageId: string
): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "stored_images" WHERE "id" = ${storedImageId} FOR UPDATE`;
}

const tenthFrameScore = (value: Prisma.JsonValue | null): number | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const score = (value as Prisma.JsonObject).score;
  return typeof score === 'number' && Number.isFinite(score) ? score : null;
};

const scoreValue = (score: LeagueScoreInput): number | null => {
  const total =
    typeof score.totalScore === 'number' && Number.isFinite(score.totalScore)
      ? score.totalScore
      : null;
  const tenth = tenthFrameScore(score.tenthFrame);
  if (total === null && tenth === null) return null;
  return Math.max(total ?? 0, tenth ?? 0);
};

const awardPoint = (teamScore: number, opponentScore: number) =>
  teamScore === opponentScore
    ? { teamPoints: 0.5, opponentPoints: 0.5 }
    : {
        teamPoints: teamScore > opponentScore ? 1 : 0,
        opponentPoints: opponentScore > teamScore ? 1 : 0
      };

export function calculateLeagueGameResult(
  image: LeagueImageInput
): CalculatedLeagueGameResult | null {
  if (
    !image.isLeagueGame ||
    !image.teamId ||
    !image.opponentTeamId ||
    image.teamId === image.opponentTeamId
  ) {
    return null;
  }

  const effectiveScores = Array.from(
    image.scores.reduce<Map<number, LeagueScoreInput>>((scores, score) => {
      const existing = scores.get(score.gameIndex);
      if (!existing || (existing.isEstimate && !score.isEstimate)) {
        scores.set(score.gameIndex, score);
      }
      return scores;
    }, new Map())
  )
    .map(([, score]) => ({
      ...score,
      assignedTeamId:
        score.teamId ?? (score.gameIndex < 4 ? image.teamId : image.opponentTeamId),
      score: scoreValue(score)
    }))
    .filter((score) => score.score !== null);

  if (effectiveScores.length !== 8) return null;

  const rankTeam = (teamId: string) =>
    effectiveScores
      .filter((score) => score.assignedTeamId === teamId)
      .sort((left, right) => right.score! - left.score! || left.gameIndex - right.gameIndex);

  const teamScores = rankTeam(image.teamId);
  const opponentScores = rankTeam(image.opponentTeamId);
  if (teamScores.length !== 4 || opponentScores.length !== 4) return null;

  const points: CalculatedPoint[] = teamScores.map((teamScore, index) => {
    const opponentScore = opponentScores[index];
    return {
      pointIndex: index,
      kind: LeagueGamePointKind.PLAYER,
      rank: index + 1,
      teamScore: teamScore.score!,
      opponentScore: opponentScore.score!,
      ...awardPoint(teamScore.score!, opponentScore.score!),
      teamBowlingScoreId: teamScore.id,
      opponentBowlingScoreId: opponentScore.id,
      teamPlayerId: teamScore.playerId,
      opponentPlayerId: opponentScore.playerId
    };
  });
  const teamTotal = teamScores.reduce((total, score) => total + score.score!, 0);
  const opponentTotal = opponentScores.reduce((total, score) => total + score.score!, 0);

  points.push({
    pointIndex: 4,
    kind: LeagueGamePointKind.TEAM_TOTAL,
    rank: null,
    teamScore: teamTotal,
    opponentScore: opponentTotal,
    ...awardPoint(teamTotal, opponentTotal),
    teamBowlingScoreId: null,
    opponentBowlingScoreId: null,
    teamPlayerId: null,
    opponentPlayerId: null
  });

  return {
    storedImageId: image.id,
    tenantId: image.tenantId,
    teamId: image.teamId,
    opponentTeamId: image.opponentTeamId,
    teamScore: teamTotal,
    opponentScore: opponentTotal,
    teamPoints: points.reduce((total, point) => total + point.teamPoints, 0),
    opponentPoints: points.reduce((total, point) => total + point.opponentPoints, 0),
    points
  };
}

export async function syncLeagueGameResult(
  tx: Prisma.TransactionClient,
  storedImageId: string
): Promise<CalculatedLeagueGameResult | null> {
  await lockLeagueGameSource(tx, storedImageId);

  const image = await tx.storedImage.findUnique({
    where: { id: storedImageId },
    select: {
      id: true,
      tenantId: true,
      isLeagueGame: true,
      teamId: true,
      opponentTeamId: true,
      scores: {
        orderBy: [{ gameIndex: 'asc' }, { isEstimate: 'asc' }, { updatedAt: 'desc' }],
        select: {
          id: true,
          gameIndex: true,
          isEstimate: true,
          teamId: true,
          playerId: true,
          totalScore: true,
          tenthFrame: true
        }
      }
    }
  });

  if (!image) return null;
  const result = calculateLeagueGameResult(image);
  if (!result) {
    await tx.leagueGameResult.deleteMany({ where: { storedImageId } });
    return null;
  }

  await tx.leagueGameResult.upsert({
    where: { storedImageId },
    update: {
      tenantId: result.tenantId,
      teamId: result.teamId,
      opponentTeamId: result.opponentTeamId,
      teamScore: result.teamScore,
      opponentScore: result.opponentScore,
      teamPoints: result.teamPoints,
      opponentPoints: result.opponentPoints,
      calculationVersion: LEAGUE_RESULT_CALCULATION_VERSION,
      calculatedAt: new Date()
    },
    create: {
      storedImageId,
      tenantId: result.tenantId,
      teamId: result.teamId,
      opponentTeamId: result.opponentTeamId,
      teamScore: result.teamScore,
      opponentScore: result.opponentScore,
      teamPoints: result.teamPoints,
      opponentPoints: result.opponentPoints,
      calculationVersion: LEAGUE_RESULT_CALCULATION_VERSION
    }
  });
  await tx.leagueGamePointResult.deleteMany({ where: { storedImageId } });
  await tx.leagueGamePointResult.createMany({
    data: result.points.map((point) => ({ storedImageId, ...point }))
  });

  return result;
}
