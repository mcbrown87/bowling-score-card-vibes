import { LeagueGamePointKind } from '@prisma/client';
import { calculateLeagueGameResult } from './leagueGameResults';

const score = (
  gameIndex: number,
  totalScore: number | null,
  options: { id?: string; isEstimate?: boolean; teamId?: string | null; tenthScore?: number } = {}
) => ({
  id: options.id ?? `score-${gameIndex}-${options.isEstimate ? 'estimate' : 'corrected'}`,
  gameIndex,
  isEstimate: options.isEstimate ?? false,
  teamId: options.teamId ?? (gameIndex < 4 ? 'team-1' : 'team-2'),
  playerId: `player-${gameIndex}`,
  totalScore,
  tenthFrame:
    options.tenthScore === undefined ? { score: totalScore } : { score: options.tenthScore }
});

const image = (scores = [210, 180, 160, 150, 200, 190, 160, 140].map((value, index) => score(index, value))) => ({
  id: 'image-1',
  tenantId: 'tenant-1',
  isLeagueGame: true,
  teamId: 'team-1',
  opponentTeamId: 'team-2',
  scores
});

describe('league game result calculation', () => {
  it('persists four ranked player points plus the team-total point', () => {
    const result = calculateLeagueGameResult(image());

    expect(result).toMatchObject({
      teamScore: 700,
      opponentScore: 690,
      teamPoints: 3.5,
      opponentPoints: 1.5
    });
    expect(result?.points).toHaveLength(5);
    expect(result?.points[0]).toMatchObject({
      kind: LeagueGamePointKind.PLAYER,
      rank: 1,
      teamScore: 210,
      opponentScore: 200,
      teamPoints: 1,
      opponentPoints: 0
    });
    expect(result?.points[2]).toMatchObject({ teamPoints: 0.5, opponentPoints: 0.5 });
    expect(result?.points[4]).toMatchObject({
      kind: LeagueGamePointKind.TEAM_TOTAL,
      teamScore: 700,
      opponentScore: 690,
      teamPoints: 1,
      opponentPoints: 0
    });
  });

  it('prefers a manual correction and uses the greater total or tenth-frame score', () => {
    const scores = image().scores;
    scores.push(score(0, 100, { id: 'old-estimate', isEstimate: true, tenthScore: 100 }));
    scores[0] = score(0, 205, { id: 'manual-correction', tenthScore: 220 });

    const result = calculateLeagueGameResult(image(scores));

    expect(result?.points[0]).toMatchObject({
      teamBowlingScoreId: 'manual-correction',
      teamScore: 220
    });
    expect(result?.teamScore).toBe(710);
  });

  it('does not fall back to an estimate when the authoritative correction is unusable', () => {
    const scores = image().scores.map((item) => ({ ...item, isEstimate: true }));
    scores.push({
      ...score(0, null, { id: 'unusable-correction' }),
      tenthFrame: null
    });

    expect(calculateLeagueGameResult(image(scores))).toBeNull();
  });

  it('uses game index as the deterministic order for tied player scores', () => {
    const scores = [200, 200, 180, 170, 210, 190, 180, 160].map((value, index) =>
      score(index, value)
    );

    const result = calculateLeagueGameResult(image(scores));

    expect(result?.points[0].teamBowlingScoreId).toBe('score-0-corrected');
    expect(result?.points[1].teamBowlingScoreId).toBe('score-1-corrected');
  });

  it.each([
    { label: 'not tagged', patch: { isLeagueGame: false } },
    { label: 'missing a team', patch: { opponentTeamId: null } },
    { label: 'same team twice', patch: { opponentTeamId: 'team-1' } },
    { label: 'missing a score', patch: { scores: image().scores.slice(0, 7) } },
    {
      label: 'four scores are not assigned to each side',
      patch: { scores: image().scores.map((item) => ({ ...item, teamId: 'team-1' })) }
    }
  ])('does not produce a result when the game is $label', ({ patch }) => {
    expect(calculateLeagueGameResult({ ...image(), ...patch })).toBeNull();
  });
});
