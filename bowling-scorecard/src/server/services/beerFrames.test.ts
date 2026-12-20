import type { Prisma } from '@prisma/client';
import { calculateBeerFrames, syncBeerFrames } from './beerFrames';

const score = (gameIndex: number, pins: number, overrides = {}) => ({
  gameIndex,
  isEstimate: false,
  teamId: null,
  playerId: `player-${gameIndex}`,
  playerName: `Player ${gameIndex}`,
  frames: Array.from({ length: 9 }, () => ({ rolls: [{ pins }] })),
  tenthFrame: { rolls: [{ pins }, { pins: 10 }] },
  ...overrides
});

const image = {
  isLeagueGame: false,
  teamId: 'home',
  opponentTeamId: null,
  scores: [score(0, 9), score(1, 10), score(2, 10)]
};

it('uses corrected rows and counts each lineup separately, including tenth-frame first balls', () => {
  const frames = calculateBeerFrames({
    ...image,
    isLeagueGame: true,
    opponentTeamId: 'away',
    scores: [
      score(0, 10, { isEstimate: true }),
      ...image.scores,
      score(4, 10),
      score(5, 9),
      score(6, 10)
    ]
  });

  expect(frames).toHaveLength(20);
  expect(frames).toContainEqual(expect.objectContaining({
    frameNumber: 10, teamId: 'home', playerId: 'player-0'
  }));
  expect(frames).toContainEqual(expect.objectContaining({
    frameNumber: 10, teamId: 'away', playerId: 'player-5'
  }));
});

it('does not count an incomplete lineup or guess a missing league assignment', () => {
  expect(calculateBeerFrames({
    ...image, scores: [score(0, 9), score(1, 10), score(2, 10, { tenthFrame: null })]
  })).toEqual([]);
  expect(calculateBeerFrames({ ...image, isLeagueGame: true })).toEqual([]);
});

it('keeps purchases for the same player and clears them when responsibility changes', async () => {
  const boughtAt = new Date('2026-12-01T00:00:00Z');
  const previousFrames = calculateBeerFrames(image).map((frame) => ({
    ...frame, storedImageId: 'image', boughtAt
  }));
  const nextScores = [
    score(0, 9, { playerName: 'Corrected name', tenthFrame: { rolls: [{ pins: 10 }] } }),
    score(1, 10, { tenthFrame: { rolls: [{ pins: 9 }] } }),
    score(2, 10)
  ];
  const createMany = jest.fn();
  const deleteMany = jest.fn();
  const tx = {
    storedImage: {
      findUnique: jest.fn().mockResolvedValue({
        ...image, scores: nextScores, beerFrames: previousFrames
      })
    },
    beerFrame: { createMany, deleteMany }
  } as unknown as Prisma.TransactionClient;

  await expect(syncBeerFrames(tx, 'image')).resolves.toBe(10);
  expect(deleteMany).toHaveBeenCalledTimes(1);
  expect(createMany).toHaveBeenCalledWith({
    data: expect.arrayContaining([
      expect.objectContaining({ frameNumber: 1, playerId: 'player-0', boughtAt }),
      expect.objectContaining({ frameNumber: 10, playerId: 'player-1', boughtAt: null })
    ])
  });
});
