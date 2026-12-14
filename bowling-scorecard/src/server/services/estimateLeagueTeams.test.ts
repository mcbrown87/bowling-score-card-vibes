import type { Prisma } from '@prisma/client';

import { estimateLeagueTeams } from './estimateLeagueTeams';

const card = { id: 'card', tenantId: 'tenant', teamId: null, opponentTeamId: null };
const players = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const history = players.map((playerId, index) => ({
  playerId,
  teamId: index < 4 ? 'home' : 'away'
}));

const transaction = (rows = history, disabled: typeof history = []) => ({
  bowlingScore: { groupBy: jest.fn().mockResolvedValue(rows) },
  storedImage: { findMany: jest.fn().mockResolvedValue([]) },
  teamRosterPlayerStatus: { findMany: jest.fn().mockResolvedValue(disabled) }
});

describe('estimateLeagueTeams', () => {
  function estimate(
    tx = transaction(),
    lineup: (string | null)[] = players,
    teams: { teamId?: string; opponentTeamId?: string } = {}
  ) {
    return estimateLeagueTeams(tx as unknown as Prisma.TransactionClient, { ...card, ...teams }, lineup);
  }

  it('uses verified league scores from other cards in the same tenant', async () => {
    const tx = transaction();
    await expect(estimate(tx)).resolves.toEqual({ teamId: 'home', opponentTeamId: 'away' });
    expect(tx.bowlingScore.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        isEstimate: false,
        team: { tenantId: 'tenant' },
        storedImage: expect.objectContaining({
          id: { not: 'card' },
          tenantId: 'tenant',
          isLeagueGame: true
        })
      })
    }));
  });

  it.each([
    ['missing history', transaction(history.slice(1)), players],
    ['an unreadable name', transaction(), [null, ...players.slice(1)]],
    ['conflicting history', transaction([...history, { playerId: 'a', teamId: 'other' }]), players],
    ['a disabled roster member', transaction(history, [history[0]]), players]
  ] as const)('leaves only the uncertain side blank with %s', async (_reason, tx, lineup) => {
    await expect(estimate(tx, [...lineup])).resolves.toEqual({ teamId: null, opponentTeamId: 'away' });
  });

  const labeledCard = (teamId: string) => ({
    team: { id: teamId, tenantId: 'tenant' },
    opponentTeam: { id: 'away', tenantId: 'tenant' },
    scores: history.map(({ playerId }, gameIndex) => ({
      playerId,
      gameIndex,
      isEstimate: true,
      teamId: gameIndex < 4 ? teamId : 'away'
    }))
  });

  it('matches an exact estimated lineup despite partial history on another team', async () => {
    const tx = transaction([{ playerId: 'e', teamId: 'other' }], [history[0]]);
    tx.storedImage.findMany.mockResolvedValue([labeledCard('home')]);

    await expect(estimate(tx, [...players.slice(0, 4), 'h', 'e', 'g', 'f'])).resolves.toEqual({
      teamId: null,
      opponentTeamId: 'away'
    });
  });

  it('leaves a side blank when the same lineup has different team labels', async () => {
    const tx = transaction();
    tx.storedImage.findMany.mockResolvedValue([labeledCard('home'), labeledCard('other')]);
    await expect(estimate(tx)).resolves.toEqual({ teamId: null, opponentTeamId: 'away' });
  });

  it('leaves both sides blank when a player appears twice', async () => {
    await expect(estimate(transaction(), ['e', ...players.slice(1)])).resolves.toEqual({
      teamId: null,
      opponentTeamId: null
    });
  });

  it('leaves both sides blank when both lineups match the same team', async () => {
    const tx = transaction(history.map(({ playerId }) => ({ playerId, teamId: 'home' })));
    await expect(estimate(tx)).resolves.toEqual({ teamId: null, opponentTeamId: null });
  });

  it('fills a missing team alongside a compatible existing selection', async () => {
    await expect(estimate(transaction(), players, { teamId: 'home' })).resolves.toEqual({
      teamId: 'home',
      opponentTeamId: 'away'
    });
  });

  it('preserves the existing selection and abstains when the lineup contradicts it', async () => {
    await expect(estimate(transaction(), players, { teamId: 'other' })).resolves.toEqual({
      teamId: 'other',
      opponentTeamId: null
    });
  });
});
