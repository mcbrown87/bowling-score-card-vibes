import { Prisma } from '@prisma/client';
import { z } from 'zod';

import { prisma } from '@/server/db/client';

const id = z.string().min(1).max(100);
const timestamp = z.string().datetime({ offset: true });
const cursorTuple = z.tuple([timestamp, id, z.number().int().min(-2147483648).max(2147483647)]);

export const playerScoresInput = {
  playerId: id,
  startDate: timestamp.optional(),
  endDate: timestamp.optional(),
  leagueOnly: z.boolean().optional(),
  includeFrames: z.boolean().optional(),
  pageSize: z.number().int().min(1).max(50).optional(),
  cursor: z.string().max(512).regex(/^[A-Za-z0-9_-]+$/).optional()
};

type Input = z.infer<z.ZodObject<typeof playerScoresInput>>;
type Row = {
  id: string;
  scorecardId: string;
  createdAt: Date;
  gameIndex: number;
  totalScore: number | null;
  isLeagueGame: boolean;
  isEstimate: boolean;
  team: { id: string; name: string } | null;
  frames?: Prisma.JsonValue;
  tenthFrame?: Prisma.JsonValue;
};

function decodeCursor(cursor: string) {
  try {
    return cursorTuple.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new Error('Invalid player scores cursor.');
  }
}

export async function getPlayerScores(userId: string, tenantId: string, input: Input) {
  const { playerId, startDate, endDate, leagueOnly, includeFrames, pageSize = 20, cursor } = input;
  const start = startDate ? new Date(startDate) : undefined;
  const end = endDate ? new Date(endDate) : undefined;
  if ((start && !Number.isFinite(+start)) || (end && !Number.isFinite(+end)) ||
      (start && end && start >= end)) {
    throw new Error('Expected a valid date range with startDate before endDate.');
  }
  const after = cursor ? decodeCursor(cursor) : undefined;

  const rows = await prisma.$queryRaw<Row[]>`
    SELECT score.id, card.id AS "scorecardId", card."createdAt", score."gameIndex",
      score."totalScore", card."isLeagueGame", score."isEstimate",
      CASE WHEN team.id IS NOT NULL THEN json_build_object('id', team.id, 'name', team.name) END AS team
      ${includeFrames ? Prisma.sql`, score.frames, score."tenthFrame"` : Prisma.empty}
    FROM bowling_scores score
    JOIN stored_images card ON card.id = score."storedImageId"
    JOIN players player ON player.id = score."playerId"
    LEFT JOIN bowling_teams team ON team.id = score."teamId" AND team."tenantId" = card."tenantId"
    WHERE player.id = ${playerId} AND player."userId" = ${userId} AND player."tenantId" = ${tenantId}
      AND card."userId" = ${userId} AND card."tenantId" = ${tenantId}
      AND EXISTS (
        SELECT 1 FROM tenant_memberships membership
        WHERE membership."tenantId" = card."tenantId" AND membership."userId" = card."userId"
      )
      AND (NOT score."isEstimate" OR NOT EXISTS (
        SELECT 1 FROM bowling_scores corrected
        WHERE corrected."storedImageId" = score."storedImageId"
          AND corrected."gameIndex" = score."gameIndex" AND NOT corrected."isEstimate"
      ))
      ${start ? Prisma.sql`AND card."createdAt" >= ${start}` : Prisma.empty}
      ${end ? Prisma.sql`AND card."createdAt" < ${end}` : Prisma.empty}
      ${leagueOnly ? Prisma.sql`AND card."isLeagueGame"` : Prisma.empty}
      ${after ? Prisma.sql`AND (card."createdAt", card.id, score."gameIndex") >
        (${new Date(after[0])}, ${after[1]}, ${after[2]}::integer)` : Prisma.empty}
    ORDER BY card."createdAt", card.id, score."gameIndex"
    LIMIT ${pageSize + 1}
  `.catch(() => {
    throw new Error('Could not read bowling data.');
  });
  const page = rows.slice(0, pageSize);
  const last = page[page.length - 1];
  return {
    items: page.map(({ gameIndex, ...row }) => ({
      ...row, sessionId: null, gameNumber: null, lineupPosition: null
    })),
    nextCursor: rows.length > pageSize
      ? Buffer.from(JSON.stringify([last.createdAt, last.scorecardId, last.gameIndex])).toString('base64url')
      : null
  };
}
