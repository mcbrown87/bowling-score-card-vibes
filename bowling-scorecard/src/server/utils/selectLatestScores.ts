export const selectLatestScores = <Score extends { gameIndex: number; isEstimate: boolean }>(
  scores: Score[]
): Score[] =>
  Object.values(
    scores.reduce<Record<number, (typeof scores)[number]>>((acc, score) => {
      const existing = acc[score.gameIndex];
      if (!existing || (existing.isEstimate && !score.isEstimate)) {
        acc[score.gameIndex] = score;
      }
      return acc;
    }, {})
  ).sort((a, b) => a.gameIndex - b.gameIndex);
