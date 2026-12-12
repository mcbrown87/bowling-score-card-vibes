import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { prisma } from '@/server/db/client';
import { selectLatestScores } from '@/server/serializers/storedImage';
import { scope } from './config';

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

export function bowlingServer(userId: string, tenantId: string) {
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
    ...descriptor, description: 'Read a saved scorecard and its scores by ID.',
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
    return result({ ...summary, games: selectLatestScores(scores) });
  });

  server.registerTool('list_teams', {
    ...descriptor, description: 'List bowling teams you own in the connected workspace.', inputSchema: pageInput
  }, async ({ after, limit = 20 }) => page(await query(prisma.bowlingTeam.findMany({
    ...pagination(after, limit), select: { id: true, name: true }
  })), limit));

  server.registerTool('list_players', {
    ...descriptor, description: 'List bowling players you own in the connected workspace.', inputSchema: pageInput
  }, async ({ after, limit = 20 }) => page(await query(prisma.player.findMany({
    ...pagination(after, limit), select: { id: true, name: true }
  })), limit));

  return server;
}
