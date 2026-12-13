import { z } from 'zod';

import type { Game } from '@/types/bowling';
import { aggregateBowlingStats } from '@/utils/playerBowlingStats';
import { getAverageFrameGains } from '@/utils/playerFrameHeatmap';
import { recalculateGame } from '@/utils/recalculateGame';
import { getPlayerScores, playerScoresInput } from './playerScores';

export const playerStatsInput = {
  playerId: playerScoresInput.playerId,
  startDate: playerScoresInput.startDate,
  endDate: playerScoresInput.endDate,
  leagueOnly: playerScoresInput.leagueOnly
};

type Input = z.infer<z.ZodObject<typeof playerStatsInput>>;

const frame = z.object({
  rolls: z.array(z.object({ pins: z.number().int().min(0).max(10), isSplit: z.boolean().optional() })),
  isStrike: z.boolean(),
  isSpare: z.boolean(),
  score: z.number().nullable().optional().transform((score) => score ?? undefined)
});
const regularFrame = frame.refine(({ rolls }) =>
  rolls[0]?.pins === 10 || (rolls.length === 2 && rolls[0].pins + rolls[1].pins <= 10)
);
const tenthFrame = frame.refine(({ rolls }) => {
  if (rolls.length < 2) return false;
  const [first, second, third] = rolls.map((roll) => roll.pins);
  if (first === 10) return rolls.length === 3 && (second === 10 || second + third <= 10);
  if (first + second === 10) return rolls.length === 3;
  return first + second < 10 && rolls.length === 2;
});
const gameFrames = z.object({ frames: z.array(regularFrame).length(9), tenthFrame });

export async function getPlayerStats(userId: string, tenantId: string, input: Input) {
  const games: Game[] = [];
  let gameCount = 0;
  let scoredGameCount = 0;
  let scoreSum = 0;
  let highScore: number | null = null;
  let lowScore: number | null = null;
  let cursor: string | undefined;

  do {
    const page = await getPlayerScores(userId, tenantId, {
      ...input, includeFrames: true, pageSize: 50, cursor
    });
    for (const row of page.items) {
      gameCount += 1;
      if (row.totalScore !== null) {
        scoredGameCount += 1;
        scoreSum += row.totalScore;
        highScore = Math.max(highScore ?? row.totalScore, row.totalScore);
        lowScore = Math.min(lowScore ?? row.totalScore, row.totalScore);
      }

      const parsed = gameFrames.safeParse(row);
      if (parsed.success) {
        const { frames, tenthFrame } = parsed.data;
        const totalScore = row.totalScore ?? tenthFrame.score;
        const game = { frames, tenthFrame, playerName: '', totalScore: totalScore ?? 0 };
        games.push(totalScore === undefined ? recalculateGame(game) : game);
      }
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  const averages = getAverageFrameGains(games);
  const frames = averages.map((averagePoints, index) => {
    const strikeCount = games.filter((game) =>
      (index === 9 ? game.tenthFrame : game.frames[index]).rolls[0].pins === 10
    ).length;
    return {
      frame: index + 1,
      averagePoints: games.length ? averagePoints : null,
      strikeCount,
      strikeOpportunities: games.length,
      strikePercentage: games.length ? 100 * strikeCount / games.length : null
    };
  });
  const strikeCount = frames.reduce((sum, entry) => sum + entry.strikeCount, 0);
  const strikeOpportunities = games.length * 10;
  return {
    gameCount,
    scoredGameCount,
    frameGameCount: games.length,
    averageScore: scoredGameCount ? scoreSum / scoredGameCount : null,
    highScore,
    lowScore,
    rackStats: games.length ? aggregateBowlingStats(games) : null,
    frameStrikes: {
      strikeCount,
      strikeOpportunities,
      strikePercentage: strikeOpportunities ? 100 * strikeCount / strikeOpportunities : null
    },
    frames
  };
}
