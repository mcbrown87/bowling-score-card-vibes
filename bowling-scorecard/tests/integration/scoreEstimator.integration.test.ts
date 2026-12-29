import { prisma } from '@/server/db/client';
import { processScoreEstimatorJob } from '@/server/services/scoreEstimator';
import { getObject } from '@/server/storage/client';
import { normalizeImageDataUrl } from '@/server/utils/image';
import { runProvider } from '@/server/providers';
import { BOWLING_EXTRACTION_PROMPT } from '@/server/prompts/bowling';
import { getProviderModel, getRuntimeSettings } from '@/server/config/appConfig';
import { createTenantUserFixture, resetDatabase } from './helpers';

jest.mock('@/server/storage/client', () => ({
  getObject: jest.fn()
}));

jest.mock('@/server/utils/image', () => ({
  normalizeImageDataUrl: jest.fn()
}));

jest.mock('@/server/providers', () => ({
  runProvider: jest.fn()
}));

jest.mock('@/server/config/appConfig', () => ({
  getRuntimeSettings: jest.fn(),
  getProviderModel: jest.fn()
}));

jest.mock('@/server/utils/logger', () => ({
  logger: { error: jest.fn(), info: jest.fn() }
}));

const mockGetObject = getObject as jest.MockedFunction<typeof getObject>;
const mockNormalizeImageDataUrl = normalizeImageDataUrl as jest.MockedFunction<
  typeof normalizeImageDataUrl
>;
const mockRunProvider = runProvider as jest.MockedFunction<typeof runProvider>;
const mockGetRuntimeSettings = getRuntimeSettings as jest.MockedFunction<typeof getRuntimeSettings>;
const mockGetProviderModel = getProviderModel as jest.MockedFunction<typeof getProviderModel>;

const buildGame = (playerName: string, totalScore = 20) => ({
  playerName,
  totalScore,
  frames: Array.from({ length: 9 }, () => ({
    rolls: [{ pins: 1 }, { pins: 1 }],
    isStrike: false,
    isSpare: false,
    score: 2
  })),
  tenthFrame: {
    rolls: [{ pins: 1 }, { pins: 1 }],
    isStrike: false,
    isSpare: false,
    score: totalScore
  }
});

async function createRequestFixture(options: { isLeagueGame?: boolean; inferLeagueGame?: boolean } = {}) {
  const fixture = await createTenantUserFixture(`estimator-${Date.now()}`);
  const image = await prisma.storedImage.create({
    data: {
      bucket: 'test-bucket',
      objectKey: `${fixture.user.id}/score.jpg`,
      originalFileName: 'score.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 128,
      isLeagueGame: options.isLeagueGame ?? false,
      tenantId: fixture.tenant.id,
      userId: fixture.user.id
    }
  });
  const prompt = await prisma.prompt.create({
    data: { version: `test-${image.id}`, content: 'extract scores' }
  });
  const request = await prisma.lLMRequest.create({
    data: {
      storedImageId: image.id,
      promptId: prompt.id,
      provider: 'openai',
      model: 'test-model',
      status: 'queued',
      rawRequest: { inferLeagueGame: options.inferLeagueGame ?? false }
    }
  });

  return { ...fixture, image, request };
}

describe('score estimator processor with PostgreSQL', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetDatabase();
    mockGetRuntimeSettings.mockResolvedValue({
      activeProvider: 'openai',
      openaiModel: 'current-openai-model',
      anthropicModel: 'unused-anthropic-model'
    });
    mockGetProviderModel.mockResolvedValue('test-model');
    mockGetObject.mockResolvedValue({ Body: Buffer.from('image bytes') });
    mockNormalizeImageDataUrl.mockResolvedValue({
      converted: false,
      dataUrl: 'data:image/jpeg;base64,aW1hZ2UgYnl0ZXM='
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each(['openai', 'local'])('replaces estimates and preserves corrections for a queued %s job', async (provider) => {
    const fixture = await createRequestFixture();
    await prisma.lLMRequest.update({
      where: { id: fixture.request.id },
      data: { provider }
    });
    await prisma.bowlingScore.createMany({
      data: [
        {
          storedImageId: fixture.image.id,
          gameIndex: 0,
          playerName: 'Old estimate',
          totalScore: 10,
          frames: [],
          isEstimate: true
        },
        {
          storedImageId: fixture.image.id,
          gameIndex: 0,
          playerName: 'Manual correction',
          totalScore: 30,
          frames: [],
          isEstimate: false
        }
      ]
    });
    mockRunProvider.mockResolvedValue({
      games: [buildGame('  Jane   Bowler ', 120)],
      model: 'provider-model',
      rawText: 'raw provider text',
      usage: null
    });

    await expect(
      processScoreEstimatorJob({
        storedImageId: fixture.image.id,
        llmRequestId: fixture.request.id
      })
    ).resolves.toEqual({ storedImageId: fixture.image.id, games: 1 });

    const request = await prisma.lLMRequest.findUniqueOrThrow({ where: { id: fixture.request.id } });
    expect(mockRunProvider).toHaveBeenCalledWith('openai', expect.objectContaining({
      model: provider === 'local' ? 'current-openai-model' : 'test-model'
    }));
    expect(request.status).toBe('succeeded');
    expect(request.provider).toBe('openai');
    expect(request.model).toBe('provider-model');
    expect(request.completedAt).not.toBeNull();

    const scores = await prisma.bowlingScore.findMany({
      where: { storedImageId: fixture.image.id },
      orderBy: { isEstimate: 'asc' },
      include: { player: true }
    });
    expect(scores).toHaveLength(2);
    expect(scores.find((score) => !score.isEstimate)?.playerName).toBe('Manual correction');
    const estimate = scores.find((score) => score.isEstimate);
    expect(estimate?.playerName).toBe('Jane Bowler');
    expect(estimate?.player?.normalizedName).toBe('jane bowler');
    expect(estimate?.totalScore).toBe(120);
  });

  it('marks the request failed and retains prior estimates when the provider rejects', async () => {
    const fixture = await createRequestFixture();
    const prior = await prisma.bowlingScore.create({
      data: {
        storedImageId: fixture.image.id,
        gameIndex: 0,
        playerName: 'Prior estimate',
        totalScore: 50,
        frames: [],
        isEstimate: true
      }
    });
    mockRunProvider.mockRejectedValue(new Error('provider unavailable'));

    await expect(
      processScoreEstimatorJob({
        storedImageId: fixture.image.id,
        llmRequestId: fixture.request.id
      })
    ).rejects.toThrow('provider unavailable');

    await expect(
      prisma.lLMRequest.findUniqueOrThrow({ where: { id: fixture.request.id } })
    ).resolves.toMatchObject({ status: 'failed', errorMessage: 'provider unavailable' });
    await expect(prisma.bowlingScore.findUnique({ where: { id: prior.id } })).resolves.not.toBeNull();
  });

  it.each([
    { rowCount: 7, inferLeagueGame: true, expected: false },
    { rowCount: 8, inferLeagueGame: true, expected: true },
    { rowCount: 9, inferLeagueGame: true, expected: false },
    { rowCount: 8, inferLeagueGame: false, expected: false }
  ])('classifies $rowCount rows with inference set to $inferLeagueGame', async ({
    rowCount, inferLeagueGame, expected
  }) => {
    const fixture = await createRequestFixture({ inferLeagueGame });
    const games = Array.from({ length: rowCount }, (_, index) => buildGame(`Player ${index + 1}`));
    mockRunProvider.mockResolvedValue({ games, model: 'test-model', rawText: '' });

    await processScoreEstimatorJob({
      storedImageId: fixture.image.id,
      llmRequestId: fixture.request.id
    });

    await expect(prisma.storedImage.findUniqueOrThrow({ where: { id: fixture.image.id } }))
      .resolves.toMatchObject({ isLeagueGame: expected });
  });

  it('rejects incomplete league results before replacing existing estimates', async () => {
    const fixture = await createRequestFixture({ isLeagueGame: true });
    const prior = await prisma.bowlingScore.create({
      data: {
        storedImageId: fixture.image.id,
        gameIndex: 0,
        playerName: 'Prior league estimate',
        totalScore: 80,
        frames: [],
        isEstimate: true
      }
    });
    mockRunProvider.mockResolvedValue({
      games: [buildGame('Only Player')],
      model: 'test-model',
      rawText: null,
      usage: null
    });

    await expect(
      processScoreEstimatorJob({
        storedImageId: fixture.image.id,
        llmRequestId: fixture.request.id
      })
    ).rejects.toThrow('expected player scores');

    expect(mockRunProvider).toHaveBeenCalledWith('openai', expect.objectContaining({
      prompt: BOWLING_EXTRACTION_PROMPT
    }));
    await expect(prisma.bowlingScore.findUnique({ where: { id: prior.id } })).resolves.not.toBeNull();
  });

  it.each(['existing assignments', 'verified history', 'team labels on estimates'] as const)(
    'persists league team assignments using %s',
    async (source) => {
      const fixture = await createRequestFixture({ isLeagueGame: true });
      const [homeTeam, opponentTeam] = await Promise.all([
        prisma.bowlingTeam.create({
          data: {
            name: 'Home Team',
            normalizedName: 'home team',
            tenantId: fixture.tenant.id,
            userId: fixture.user.id
          }
        }),
        prisma.bowlingTeam.create({
          data: {
            name: 'Opponent Team',
            normalizedName: 'opponent team',
            tenantId: fixture.tenant.id,
            userId: fixture.user.id
          }
        })
      ]);
      const assignments = { teamId: homeTeam.id, opponentTeamId: opponentTeam.id };
      const games = Array.from({ length: 8 }, (_, index) => buildGame(`League Player ${index + 1}`));
      if (source === 'existing assignments') {
        await prisma.storedImage.update({ where: { id: fixture.image.id }, data: assignments });
      } else {
        const historicalCard = await prisma.storedImage.create({
          data: {
            bucket: fixture.image.bucket,
            objectKey: `${fixture.user.id}/historical.jpg`,
            tenantId: fixture.tenant.id,
            userId: fixture.user.id,
            isLeagueGame: true,
            ...assignments
          }
        });
        for (const [gameIndex, game] of games.entries()) {
          const player = await prisma.player.create({
            data: {
              tenantId: fixture.tenant.id,
              userId: fixture.user.id,
              name: game.playerName,
              normalizedName: game.playerName.toLowerCase()
            }
          });
          await prisma.bowlingScore.create({
            data: {
              storedImageId: historicalCard.id,
              gameIndex,
              playerId: player.id,
              teamId: gameIndex < 4 ? homeTeam.id : opponentTeam.id,
              frames: game.frames,
              isEstimate: source !== 'verified history'
            }
          });
        }
      }
      mockRunProvider.mockResolvedValue({ games, model: 'test-model', rawText: '' });

      await processScoreEstimatorJob({
        storedImageId: fixture.image.id,
        llmRequestId: fixture.request.id
      });

      const scores = await prisma.bowlingScore.findMany({
        where: { storedImageId: fixture.image.id },
        orderBy: { gameIndex: 'asc' }
      });
      const expected = assignments;
      await expect(prisma.storedImage.findUnique({ where: { id: fixture.image.id } }))
        .resolves.toMatchObject(expected);
      expect(scores).toHaveLength(8);
      expect(scores.map((score) => score.teamId)).toEqual(
        games.map((_, index) => index < 4 ? expected.teamId : expected.opponentTeamId)
      );
    }
  );
});
