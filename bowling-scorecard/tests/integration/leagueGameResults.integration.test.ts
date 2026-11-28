import { prisma } from '@/server/db/client';
import { syncLeagueGameResult } from '@/server/services/leagueGameResults';
import { createTenantUserFixture, resetDatabase } from './helpers';

describe('persisted league game results', () => {
  beforeEach(resetDatabase);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('replaces the projection from effective scores and removes it when invalid', async () => {
    const fixture = await createTenantUserFixture('league-result');
    const [team, opponent] = await Promise.all(
      ['Team One', 'Team Two'].map((name) =>
        prisma.bowlingTeam.create({
          data: {
            name,
            normalizedName: name.toLowerCase(),
            tenantId: fixture.tenant.id,
            userId: fixture.user.id
          }
        })
      )
    );
    const image = await prisma.storedImage.create({
      data: {
        userId: fixture.user.id,
        tenantId: fixture.tenant.id,
        teamId: team.id,
        opponentTeamId: opponent.id,
        isLeagueGame: true,
        bucket: 'test',
        objectKey: 'league-result.jpg'
      }
    });
    await prisma.bowlingScore.createMany({
      data: [210, 180, 160, 150, 200, 190, 160, 140].map((totalScore, gameIndex) => ({
        storedImageId: image.id,
        teamId: gameIndex < 4 ? team.id : opponent.id,
        gameIndex,
        playerName: `Player ${gameIndex + 1}`,
        totalScore,
        frames: [],
        tenthFrame: { score: totalScore },
        isEstimate: true
      }))
    });

    await prisma.$transaction((tx) => syncLeagueGameResult(tx, image.id));
    await expect(
      prisma.leagueGameResult.findUnique({ where: { storedImageId: image.id }, include: { points: true } })
    ).resolves.toMatchObject({ teamScore: 700, opponentScore: 690, teamPoints: 3.5 });

    await prisma.$transaction(async (tx) => {
      await tx.bowlingScore.create({
        data: {
          storedImageId: image.id,
          teamId: team.id,
          gameIndex: 0,
          playerName: 'Corrected Player',
          totalScore: 100,
          frames: [],
          tenthFrame: { score: 100 },
          isEstimate: false
        }
      });
      await syncLeagueGameResult(tx, image.id);
    });
    await expect(
      prisma.leagueGameResult.findUnique({ where: { storedImageId: image.id } })
    ).resolves.toMatchObject({ teamScore: 590, opponentScore: 690 });

    await prisma.$transaction(async (tx) => {
      await tx.storedImage.update({ where: { id: image.id }, data: { isLeagueGame: false } });
      await syncLeagueGameResult(tx, image.id);
    });
    await expect(
      prisma.leagueGameResult.findUnique({ where: { storedImageId: image.id } })
    ).resolves.toBeNull();
  });
});
