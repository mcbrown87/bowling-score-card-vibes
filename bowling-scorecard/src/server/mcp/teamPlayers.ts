import { Prisma } from '@prisma/client';

import { prisma } from '@/server/db/client';
import { LEAGUE_GAME_PLAYER_COUNT } from '@/server/prompts/bowling';

type TeamPlayerRow = {
  playerId: string;
  playerName: string;
  membershipStatus: 'active' | 'disabled';
};

export async function findTeamPlayers(
  userId: string,
  tenantId: string,
  teamId: string,
  membershipStatus: TeamPlayerRow['membershipStatus'] | undefined,
  excludePlayerIds: string[],
  after: string | undefined,
  limit: number
) {
  return prisma.$queryRaw<TeamPlayerRow[]>`
    -- Select the corrected row before attributing a game to a team.
    WITH card_games AS (
      SELECT DISTINCT ON (score."storedImageId", score."gameIndex")
        score."storedImageId", score."gameIndex", score."playerId",
        score."teamId", card."teamId" AS "primaryTeamId", card."opponentTeamId", card."isLeagueGame"
      FROM bowling_scores score
      JOIN stored_images card ON card.id = score."storedImageId"
      WHERE card."tenantId" = ${tenantId} AND card."userId" = ${userId}
        AND (card."teamId" = ${teamId} OR card."opponentTeamId" = ${teamId}
          OR card.id IN (SELECT "storedImageId" FROM bowling_scores WHERE "teamId" = ${teamId}))
      ORDER BY score."storedImageId", score."gameIndex", score."isEstimate"
    ), associated_players AS (
      SELECT "playerId" FROM (
        SELECT *, row_number() OVER (
          PARTITION BY "storedImageId" ORDER BY "gameIndex"
        ) AS position
        FROM card_games
      ) lineup
      WHERE COALESCE("teamId", CASE
        WHEN "isLeagueGame" AND "opponentTeamId" IS NOT NULL
          AND position > ${LEAGUE_GAME_PLAYER_COUNT / 2} THEN "opponentTeamId"
        ELSE "primaryTeamId"
      END) = ${teamId}
      UNION
      SELECT "playerId" FROM team_roster_player_statuses WHERE "teamId" = ${teamId}
    )
    SELECT player.id AS "playerId", player.name AS "playerName",
      CASE WHEN status."isDisabled" THEN 'disabled' ELSE 'active' END AS "membershipStatus"
    FROM associated_players association
    JOIN players player ON player.id = association."playerId"
    LEFT JOIN team_roster_player_statuses status
      ON status."teamId" = ${teamId} AND status."playerId" = player.id
    WHERE player."tenantId" = ${tenantId} AND player."userId" = ${userId}
      AND EXISTS (
        SELECT 1 FROM bowling_teams team
        JOIN tenant_memberships membership ON membership."tenantId" = team."tenantId"
        WHERE team.id = ${teamId} AND team."tenantId" = ${tenantId}
          AND team."userId" = ${userId} AND membership."userId" = ${userId}
      )
      ${membershipStatus === undefined ? Prisma.empty
        : Prisma.sql`AND COALESCE(status."isDisabled", false) = ${membershipStatus === 'disabled'}`}
      ${excludePlayerIds.length ? Prisma.sql`AND player.id NOT IN (${Prisma.join(excludePlayerIds)})` : Prisma.empty}
      ${after ? Prisma.sql`AND player.id > ${after}` : Prisma.empty}
    ORDER BY player.id
    LIMIT ${limit + 1}
  `;
}
