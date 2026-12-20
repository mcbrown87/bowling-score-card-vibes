import type { Prisma } from '@prisma/client';
import { getEligibleBeerFrameLineups } from '@/server/services/beerFrames';
import { selectLatestScores } from '@/server/utils/selectLatestScores';

export { selectLatestScores } from '@/server/utils/selectLatestScores';

export const storedImageInclude = {
  scores: {
    orderBy: [
      { gameIndex: 'asc' as const },
      { isEstimate: 'asc' as const },
      { updatedAt: 'desc' as const }
    ],
    select: {
      id: true,
      gameIndex: true,
      isEstimate: true,
      playerName: true,
      player: {
        select: {
          id: true,
          name: true
        }
      },
      team: {
        select: {
          id: true,
          name: true
        }
      },
      totalScore: true,
      frames: true,
      tenthFrame: true,
      createdAt: true,
      updatedAt: true
    }
  },
  team: {
    select: {
      id: true,
      name: true
    }
  },
  opponentTeam: {
    select: {
      id: true,
      name: true
    }
  },
  beerFrames: { orderBy: [{ frameNumber: 'asc' }, { gameIndex: 'asc' }] },
  leagueGameResult: {
    include: {
      points: {
        orderBy: { pointIndex: 'asc' as const },
        include: {
          teamPlayer: { select: { id: true, name: true } },
          opponentPlayer: { select: { id: true, name: true } }
        }
      }
    }
  },
  llmRequests: {
    orderBy: { createdAt: 'desc' as const },
    take: 5,
    select: {
      id: true,
      status: true,
      provider: true,
      promptId: true,
      model: true,
      startedAt: true,
      errorMessage: true,
      createdAt: true,
      updatedAt: true
    }
  }
} satisfies Prisma.StoredImageInclude;

export type StoredImageWithRelations = Prisma.StoredImageGetPayload<{
  include: typeof storedImageInclude;
}>;

export function canAssignStoredImageTeams(
  scoreCount: number,
  requests: { status: string }[]
) {
  return scoreCount > 0 &&
    !requests.some(({ status }) => status === 'queued' || status === 'pending') &&
    (requests.length === 0 || requests.some(({ status }) => status === 'succeeded'));
}

export const getActiveEstimate = (image: StoredImageWithRelations) =>
  image.llmRequests.find(({ status }) => status === 'queued' || status === 'pending');

export const serializeStoredImage = (image: StoredImageWithRelations) => {
  const latestScores = selectLatestScores(image.scores);
  const createdAt = image.createdAt.toISOString();
  const latestRequest = image.llmRequests[0];
  const activeRequest = getActiveEstimate(image);
  const lastEstimateError =
    latestRequest && latestRequest.status === 'failed' && latestRequest.errorMessage
      ? latestRequest.errorMessage
      : null;
  const processing = Boolean(activeRequest);

  return {
    id: image.id,
    bucket: image.bucket,
    objectKey: image.objectKey,
    team: image.team,
    opponentTeam: image.opponentTeam,
    isLeagueGame: image.isLeagueGame,
    beerFrames: {
      eligibleTeamIds: getEligibleBeerFrameLineups({
        ...image,
        scores: latestScores.map((score) => ({ ...score, teamId: score.team?.id ?? null }))
      }).map(({ teamId }) => teamId),
      frames: (image.beerFrames ?? []).map(({ teamId, playerId, playerName, gameIndex, frameNumber, boughtAt }) => ({
        teamId, playerId, playerName, gameIndex, frameNumber, boughtAt: boughtAt?.toISOString() ?? null
      }))
    },
    leagueResult: image.leagueGameResult
      ? {
          teamScore: image.leagueGameResult.teamScore,
          opponentScore: image.leagueGameResult.opponentScore,
          teamPoints: image.leagueGameResult.teamPoints,
          opponentPoints: image.leagueGameResult.opponentPoints,
          calculationVersion: image.leagueGameResult.calculationVersion,
          calculatedAt: image.leagueGameResult.calculatedAt.toISOString(),
          points: image.leagueGameResult.points.map((point) => ({
            pointIndex: point.pointIndex,
            kind: point.kind,
            rank: point.rank,
            teamScore: point.teamScore,
            opponentScore: point.opponentScore,
            teamPoints: point.teamPoints,
            opponentPoints: point.opponentPoints,
            teamPlayer: point.teamPlayer,
            opponentPlayer: point.opponentPlayer
          }))
        }
      : null,
    originalFileName: image.originalFileName,
    contentType: image.contentType,
    sizeBytes: image.sizeBytes,
    createdAt,
    previewUrl: `/api/stored-images/${image.id}/content`,
    games: latestScores.map((score) => ({
      id: score.id,
      gameIndex: score.gameIndex,
      isEstimate: score.isEstimate,
      player: score.player,
      team: score.team,
      teamId: score.team?.id ?? null,
      playerName: score.playerName,
      totalScore: score.totalScore,
      frames: score.frames,
      tenthFrame: score.tenthFrame
    })),
    canAssignTeams: canAssignStoredImageTeams(latestScores.length, image.llmRequests),
    isProcessingEstimate: processing,
    estimateProgress: activeRequest
      ? {
          startedAt: activeRequest.status === 'pending' ? activeRequest.startedAt.toISOString() : null,
          expectedDurationMs: null as number | null
        }
      : null,
    lastEstimateError
  };
};
