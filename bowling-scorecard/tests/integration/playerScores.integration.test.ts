import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { prisma } from '@/server/db/client';
import { getPlayerScores } from '@/server/mcp/playerScores';
import { bowlingServer } from '@/server/mcp/tools';
import { createTenantUserFixture, resetDatabase } from './helpers';

beforeEach(resetDatabase);

it('pages effective player games, filters uploads, and scopes access', async () => {
  const { user, tenant } = await createTenantUserFixture('player-history');
  const other = await createTenantUserFixture('other-history');
  const owner = { userId: user.id, tenantId: tenant.id };
  const player = await prisma.player.create({
    data: { ...owner, name: 'G.P.', normalizedName: 'g.p.' }
  });
  const createdAt = new Date('2026-10-12T04:00:00Z');
  const tenthFrame = { rolls: [{ pins: 9 }, { pins: 1 }, { pins: 6 }], score: 210, isSpare: true, isStrike: false };
  const frames = Array.from({ length: 9 }, () => ({ rolls: [{ pins: 10 }], isStrike: true, isSpare: false }));
  const score = { playerId: player.id, gameIndex: 0, totalScore: 210, frames, tenthFrame };
  await prisma.storedImage.create({
    data: {
      ...owner, id: 'card-a', bucket: 'test', objectKey: 'a', createdAt, isLeagueGame: true,
      scores: { create: [score, { ...score, gameIndex: 1 }, { ...score, gameIndex: 1, totalScore: 211, isEstimate: false, playerId: null }, { ...score, gameIndex: 2 }] }
    }
  });
  await prisma.storedImage.create({
    data: { ...owner, id: 'card-b', bucket: 'test', objectKey: 'b', createdAt, scores: { create: score } }
  });

  const input = { playerId: player.id, pageSize: 1, includeFrames: true, startDate: '2026-10-12T00:00:00-04:00' };
  const first = await getPlayerScores(user.id, tenant.id, input);
  expect(first.items).toMatchObject([{ scorecardId: 'card-a', frames, tenthFrame, sessionId: null, gameNumber: null, lineupPosition: 1 }]);
  expect(first.nextCursor).toEqual(expect.any(String));
  const second = await getPlayerScores(user.id, tenant.id, { ...input, cursor: first.nextCursor! });
  expect(second.items[0].id).not.toBe(first.items[0].id);
  expect(second.items[0].lineupPosition).toBe(3);
  expect(second.nextCursor).toEqual(expect.any(String));
  const third = await getPlayerScores(user.id, tenant.id, { ...input, cursor: second.nextCursor! });
  expect(third.items).toMatchObject([{ scorecardId: 'card-b', isLeagueGame: false }]);
  expect(third.nextCursor).toBeNull();
  const league = await getPlayerScores(user.id, tenant.id, { playerId: player.id, leagueOnly: true });
  expect(league.items).toHaveLength(2);
  expect(league.items[0]).not.toHaveProperty('frames');
  expect((await getPlayerScores(user.id, tenant.id, { playerId: player.id, endDate: createdAt.toISOString() })).items).toEqual([]);
  expect((await getPlayerScores(other.user.id, tenant.id, input)).items).toEqual([]);
  expect((await getPlayerScores(user.id, other.tenant.id, input)).items).toEqual([]);
  await expect(getPlayerScores(user.id, tenant.id, { ...input, endDate: createdAt.toISOString() })).rejects.toThrow('date range');
  await expect(getPlayerScores(user.id, tenant.id, { ...input, cursor: 'invalid' })).rejects.toThrow('cursor');

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  const server = bowlingServer(user.id, tenant.id, 'https://bowling.example');
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const card = await client.callTool({ name: 'get_scorecard', arguments: { id: 'card-a' } });
    expect(card.structuredContent).toHaveProperty('imageUrl', 'https://bowling.example/api/stored-images/card-a/content');
    expect(card.structuredContent).toMatchObject({
      games: [
        { gameIndex: 0, lineupPosition: 1, totalScore: 210 },
        { gameIndex: 1, lineupPosition: 2, totalScore: 211 },
        { gameIndex: 2, lineupPosition: 3, totalScore: 210 }
      ]
    });
    const { tools } = await client.listTools();
    for (const name of ['get_scorecard', 'get_player_scores']) {
      expect(tools.find((tool) => tool.name === name)?.description)
        .toContain('positions 1–4 are the first team and positions 5–8 are the second team');
    }
    const response = await client.callTool({ name: 'get_player_scores', arguments: input });
    expect(response.structuredContent).toMatchObject({
      items: [{ id: first.items[0].id, tenthFrame }], nextCursor: first.nextCursor
    });
    for (const [result, field] of [[card, 'games'], [response, 'items']] as const) {
      const games = result.structuredContent?.[field];
      expect(games).toEqual(expect.any(Array));
      for (const game of games as unknown[]) {
        expect(game).not.toHaveProperty('isEstimate');
      }
      expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(result.structuredContent) }]);
    }
    const stats = await client.callTool({
      name: 'get_player_stats', arguments: { playerId: player.id, leagueOnly: true }
    });
    expect(stats.structuredContent).toMatchObject({
      gameCount: 2, scoredGameCount: 2, frameGameCount: 2, averageScore: 210,
      highScore: 210, lowScore: 210,
      rackStats: { strikeCount: 18, strikeOpportunities: 22 },
      frameStrikes: { strikeCount: 18, strikeOpportunities: 20 }
    });
    expect(stats.structuredContent).toHaveProperty('frames.length', 10);
  } finally {
    await client.close();
    await server.close();
  }

  await prisma.tenantMembership.deleteMany({ where: owner });
  expect((await getPlayerScores(user.id, tenant.id, input)).items).toEqual([]);
});
