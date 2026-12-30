import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { prisma } from '@/server/db/client';
import { selectLatestScores } from '@/server/serializers/storedImage';
import { scope } from './config';
import { getPlayerStats, playerStatsInput } from './playerStats';
import { getPlayerScores, playerScoresInput } from './playerScores';
import { findTeamPlayers } from './teamPlayers';

const pageInput = {
  after: z.string().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(50).optional()
};

const descriptor = {
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { securitySchemes: [{ type: 'oauth2', scopes: [scope] }] }
};

function result(data: Record<string, unknown>) {
  return {
    structuredContent: JSON.parse(JSON.stringify(data)) as Record<string, unknown>,
    content: [{ type: 'text' as const, text: JSON.stringify(data) }]
  };
}

async function query<T>(operation: PromiseLike<T>) {
  try {
    return await operation;
  } catch {
    throw new Error('Could not read bowling data.');
  }
}

function page(items: { id: string }[], limit: number) {
  const rows = items.slice(0, limit);
  return result({ items: rows, nextCursor: items.length > limit ? rows[limit - 1].id : null });
}

const scorecardSummary = { id: true, createdAt: true, isLeagueGame: true } as const;
const scoreSelect = {
  id: true,
  gameIndex: true,
  playerName: true,
  totalScore: true,
  frames: true,
  tenthFrame: true,
  isEstimate: true
} as const;
const leagueTotals = { teamScore: true, opponentScore: true, teamPoints: true, opponentPoints: true } as const;
const lineupDescription = 'lineupPosition is the 1-based player position on the scorecard. In an eight-player game, positions 1–4 are the first team and positions 5–8 are the second team.';

export function bowlingServer(userId: string, tenantId: string, origin: string) {
  const server = new McpServer({ name: 'bowling-scorecard', version: '1.0.0' });
  const ownership = { userId, tenantId, tenant: { memberships: { some: { userId } } } };
  const pagination = (after: string | undefined, limit: number) => ({
    where: { ...ownership, ...(after ? { id: { gt: after } } : {}) },
    orderBy: { id: 'asc' as const },
    take: limit + 1
  });

  server.registerTool('list_scorecards', {
    ...descriptor, description: 'List your saved scorecards in the connected workspace.', inputSchema: pageInput
  }, async ({ after, limit = 20 }) => page(await query(prisma.storedImage.findMany({
    ...pagination(after, limit), select: scorecardSummary
  })), limit));

  server.registerTool('get_scorecard', {
    ...descriptor,
    description: `Read a saved scorecard by ID, including an imageUrl for a signed-in browser. Each complete game has frames 1–9 in frames and frame 10 in tenthFrame, including any bonus rolls. gameIndex is the zero-based score row index, so lineupPosition is gameIndex + 1. ${lineupDescription}`,
    inputSchema: { id: z.string().min(1).max(100) }
  }, async ({ id }) => {
    const card = await query(prisma.storedImage.findFirst({
      where: { ...ownership, id },
      select: {
        ...scorecardSummary,
        scores: { orderBy: [{ gameIndex: 'asc' }, { isEstimate: 'asc' }], select: scoreSelect },
        leagueGameResult: {
          where: { tenantId },
          select: {
            ...leagueTotals,
            points: {
              orderBy: { pointIndex: 'asc' },
              select: { pointIndex: true, kind: true, rank: true, ...leagueTotals }
            }
          }
        }
      }
    }));
    if (!card) return { isError: true, content: [{ type: 'text', text: 'Scorecard not found.' }] };
    const { scores, ...summary } = card;
    const imageUrl = new URL(`/api/stored-images/${encodeURIComponent(card.id)}/content`, origin).href;
    const games = selectLatestScores(scores).map(({ isEstimate, ...game }) => ({
      ...game, lineupPosition: game.gameIndex + 1
    }));
    return result({ ...summary, imageUrl, games });
  });

  server.registerTool('get_player_scores', {
    ...descriptor,
    description: `List saved games for a player ID from list_players. ${lineupDescription} Use get_scorecard to see the full lineup. Filter by scorecard upload timestamp (inclusive start, exclusive end), optionally restrict to league games, and request frames 1–9 and tenthFrame with includeFrames. Pass nextCursor with the same filters to continue.`,
    inputSchema: playerScoresInput
  }, async (input) => result(await getPlayerScores(userId, tenantId, input)));

  server.registerTool('get_player_stats', {
    ...descriptor,
    description: 'Summarize all saved games for a player ID, using the same date and league filters as get_player_scores. Returns score summaries, UI-style rack stats, and first-delivery strike counts for each of the ten frames.',
    inputSchema: playerStatsInput
  }, async (input) => result(await getPlayerStats(userId, tenantId, input)));

  server.registerTool('list_teams', {
    ...descriptor, description: 'List bowling teams you own in the connected workspace.', inputSchema: pageInput
  }, async ({ after, limit = 20 }) => page(await query(prisma.bowlingTeam.findMany({
    ...pagination(after, limit), select: { id: true, name: true }
  })), limit));

  server.registerTool('list_team_players', {
    ...descriptor,
    description: 'List players associated with a team ID from list_teams and their current team-specific membership status. Omit membershipStatus for all players, or filter to active or disabled. For current regular-roster attendance leaderboards, use membershipStatus active and pass known substitute IDs in excludePlayerIds by default. Include disabled members or known substitutes only when explicitly requested. Substitute designation and historical membership dates are unavailable in saved bowling data. Pass nextCursor as after with the same team and filter.',
    inputSchema: {
      ...pageInput,
      teamId: z.string().min(1).max(100),
      membershipStatus: z.enum(['active', 'disabled']).optional(),
      excludePlayerIds: z.array(z.string().min(1).max(100)).max(50).optional()
    }
  }, async ({ teamId, membershipStatus, excludePlayerIds = [], after, limit = 20 }) => {
    const team = await query(prisma.bowlingTeam.findFirst({
      where: { ...ownership, id: teamId }, select: { id: true }
    }));
    if (!team) return { isError: true, content: [{ type: 'text', text: 'Team not found.' }] };

    const rows = await query(findTeamPlayers(userId, tenantId, teamId, membershipStatus, excludePlayerIds, after, limit));
    const items = rows.slice(0, limit).map((row) => ({ ...row, teamId, isSubstitute: null }));
    return result({
      items,
      nextCursor: rows.length > limit ? items[limit - 1].playerId : null,
      membershipHistoryAvailable: false
    });
  });

  server.registerTool('list_players', {
    ...descriptor, description: 'List bowling players you own in the connected workspace.', inputSchema: pageInput
  }, async ({ after, limit = 20 }) => page(await query(prisma.player.findMany({
    ...pagination(after, limit), select: { id: true, name: true }
  })), limit));

  return server;
}
