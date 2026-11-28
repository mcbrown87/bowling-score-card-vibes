import 'dotenv/config';

import { prisma } from '@/server/db/client';
import {
  calculateLeagueGameResult,
  LEAGUE_RESULT_CALCULATION_VERSION
} from '@/server/services/leagueGameResults';

const flagValue = (name: string) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};

const sameNumber = (left: number, right: number) => Math.abs(left - right) < Number.EPSILON;

async function main() {
  const tenantId = flagValue('--tenant-id');
  const storedImageId = flagValue('--image-id');
  const objectKeyPrefix = flagValue('--object-key-prefix');
  const issues: Array<{ storedImageId: string; reason: string }> = [];
  let auditedCount = 0;
  let cursor: string | undefined;

  do {
    const images = await prisma.storedImage.findMany({
      where: {
        ...(tenantId ? { tenantId } : {}),
        ...(storedImageId ? { id: storedImageId } : {}),
        ...(objectKeyPrefix ? { objectKey: { startsWith: objectKeyPrefix } } : {}),
        OR: [{ isLeagueGame: true }, { leagueGameResult: { isNot: null } }]
      },
      orderBy: { id: 'asc' },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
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
        },
        leagueGameResult: {
          include: { points: { orderBy: { pointIndex: 'asc' } } }
        }
      }
    });

    for (const image of images) {
      auditedCount += 1;
      const expected = calculateLeagueGameResult(image);
      const actual = image.leagueGameResult;
      if (!expected && actual) {
        issues.push({ storedImageId: image.id, reason: 'unexpected result for invalid source' });
        continue;
      }
      if (expected && !actual) {
        issues.push({ storedImageId: image.id, reason: 'missing result for valid source' });
        continue;
      }
      if (!expected || !actual) continue;

      const headerMatches =
        actual.tenantId === expected.tenantId &&
        actual.teamId === expected.teamId &&
        actual.opponentTeamId === expected.opponentTeamId &&
        actual.teamScore === expected.teamScore &&
        actual.opponentScore === expected.opponentScore &&
        sameNumber(actual.teamPoints, expected.teamPoints) &&
        sameNumber(actual.opponentPoints, expected.opponentPoints) &&
        actual.calculationVersion === LEAGUE_RESULT_CALCULATION_VERSION;
      const pointsMatch =
        actual.points.length === expected.points.length &&
        expected.points.every((point, index) => {
          const stored = actual.points[index];
          return (
            stored?.pointIndex === point.pointIndex &&
            stored.kind === point.kind &&
            stored.rank === point.rank &&
            stored.teamScore === point.teamScore &&
            stored.opponentScore === point.opponentScore &&
            sameNumber(stored.teamPoints, point.teamPoints) &&
            sameNumber(stored.opponentPoints, point.opponentPoints) &&
            stored.teamBowlingScoreId === point.teamBowlingScoreId &&
            stored.opponentBowlingScoreId === point.opponentBowlingScoreId &&
            stored.teamPlayerId === point.teamPlayerId &&
            stored.opponentPlayerId === point.opponentPlayerId
          );
        });

      if (!headerMatches || !pointsMatch) {
        issues.push({
          storedImageId: image.id,
          reason: !headerMatches ? 'result header is stale' : 'point rows are stale or malformed'
        });
      }
    }

    cursor = images.length === 200 ? images[images.length - 1].id : undefined;
  } while (cursor);

  if (issues.length > 0) {
    for (const issue of issues) console.error(`${issue.storedImageId}: ${issue.reason}`);
    console.error(`Found ${issues.length} league result issue${issues.length === 1 ? '' : 's'} across ${auditedCount} image${auditedCount === 1 ? '' : 's'}.`);
    process.exitCode = 1;
    return;
  }

  console.log(`Audited ${auditedCount} league image${auditedCount === 1 ? '' : 's'}; all persisted results are consistent.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
