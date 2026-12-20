import type { BeerFrame, BowlingScore, Prisma } from '@prisma/client';
import { selectLatestScores } from '@/server/utils/selectLatestScores';
import { normalizePlayerLookupName } from './players';

type BeerFrameScore = Pick<
  BowlingScore,
  'gameIndex' | 'isEstimate' | 'teamId' | 'playerId' | 'playerName' | 'frames' | 'tenthFrame'
>;

type BeerFrameImage = {
  isLeagueGame: boolean;
  teamId: string | null;
  opponentTeamId: string | null;
  scores: BeerFrameScore[];
};

type CalculatedBeerFrame = Omit<BeerFrame, 'storedImageId' | 'boughtAt'>;

const asObject = (value: Prisma.JsonValue | undefined) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : null;

const firstBall = (frame: Prisma.JsonValue | undefined) => {
  const rolls = asObject(frame)?.rolls;
  const pins = Array.isArray(rolls) ? asObject(rolls[0])?.pins : undefined;
  return typeof pins === 'number' && Number.isInteger(pins) && pins >= 0 && pins <= 10
    ? pins
    : null;
};

type LineupScore = Omit<BeerFrameScore, 'playerId' | 'playerName'>;

export function getEligibleBeerFrameLineups<Score extends LineupScore>(
  image: Omit<BeerFrameImage, 'scores'> & { scores: Score[] }
) {
  const scores = selectLatestScores(image.scores);
  if (
    image.isLeagueGame &&
    (!image.teamId || !image.opponentTeamId) &&
    scores.some((score) => !score.teamId)
  ) {
    return [];
  }

  const lineups = new Map<string | null, Score[]>();
  for (const score of scores) {
    const teamId = score.teamId ??
      (image.isLeagueGame && score.gameIndex >= 4 ? image.opponentTeamId : image.teamId);
    const lineup = lineups.get(teamId) ?? [];
    lineup.push(score);
    lineups.set(teamId, lineup);
  }

  return Array.from(lineups, ([teamId, lineup]) => {
    if (lineup.length < 3) return [];

    const firstBallsByFrame = Array.from({ length: 10 }, (_, frameIndex) =>
      lineup.map((score) => {
        const frame = frameIndex === 9
          ? score.tenthFrame
          : Array.isArray(score.frames) ? score.frames[frameIndex] : undefined;
        return firstBall(frame);
      })
    );
    return firstBallsByFrame.some((firstBalls) => firstBalls.includes(null))
      ? []
      : [{ teamId, lineup, firstBallsByFrame }];
  }).flat();
}

export function calculateBeerFrames(image: BeerFrameImage): CalculatedBeerFrame[] {
  return getEligibleBeerFrameLineups(image).flatMap(({ teamId, lineup, firstBallsByFrame }) =>
    firstBallsByFrame.flatMap((firstBalls, frameIndex) => {
      const misses = lineup.filter((_, index) => firstBalls[index] !== 10);
      if (misses.length !== 1) return [];

      const [{ gameIndex, playerId, playerName }] = misses;
      return [{ teamId, frameNumber: frameIndex + 1, gameIndex, playerId, playerName }];
    })
  );
}

const sameFrame = (left: CalculatedBeerFrame, right: CalculatedBeerFrame) =>
  left.teamId === right.teamId && left.frameNumber === right.frameNumber;

const samePlayer = (left: CalculatedBeerFrame, right: CalculatedBeerFrame) => {
  if (left.playerId && right.playerId) return left.playerId === right.playerId;
  const name = normalizePlayerLookupName(left.playerName ?? '');
  return name !== '' && name === normalizePlayerLookupName(right.playerName ?? '');
};

// Call inside the score write transaction after locking the scorecard.
export async function syncBeerFrames(tx: Prisma.TransactionClient, storedImageId: string) {
  const image = await tx.storedImage.findUnique({
    where: { id: storedImageId },
    select: {
      isLeagueGame: true,
      teamId: true,
      opponentTeamId: true,
      scores: {
        select: {
          gameIndex: true,
          isEstimate: true,
          teamId: true,
          playerId: true,
          playerName: true,
          frames: true,
          tenthFrame: true
        }
      },
      beerFrames: true
    }
  });
  if (!image) return 0;

  const calculated = calculateBeerFrames(image);
  const matches = calculated.map((frame) => ({
    frame,
    previous: image.beerFrames.find((previous) => sameFrame(frame, previous))
  }));
  const unchanged = new Set(matches.filter(({ frame, previous }) =>
    previous && previous.gameIndex === frame.gameIndex &&
    previous.playerId === frame.playerId && previous.playerName === frame.playerName
  ).map(({ previous }) => previous));
  const removed = image.beerFrames.filter((previous) => !unchanged.has(previous));
  const added = matches.filter(({ previous }) => !unchanged.has(previous)).map(({ frame, previous }) => ({
    ...frame,
    storedImageId,
    boughtAt: previous && samePlayer(frame, previous) ? previous.boughtAt : null
  }));

  if (removed.length) {
    await tx.beerFrame.deleteMany({
      where: {
        storedImageId,
        OR: removed.map(({ frameNumber, gameIndex }) => ({ frameNumber, gameIndex }))
      }
    });
  }
  if (added.length) await tx.beerFrame.createMany({ data: added });
  return calculated.length;
}
