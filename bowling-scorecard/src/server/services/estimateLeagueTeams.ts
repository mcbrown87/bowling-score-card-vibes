import type { Prisma } from '@prisma/client';

import { LEAGUE_GAME_PLAYER_COUNT } from '@/server/prompts/bowling';
import { selectLatestScores } from '@/server/serializers/storedImage';

type LeagueCard = {
  id: string;
  tenantId: string;
  teamId: string | null;
  opponentTeamId: string | null;
};

const playersPerTeam = LEAGUE_GAME_PLAYER_COUNT / 2;

const lineupKey = (ids: (string | null)[]) =>
  ids.length === playersPerTeam && !ids.includes(null) && new Set(ids).size === playersPerTeam
    ? JSON.stringify([...ids].sort())
    : null;

export async function estimateLeagueTeams(
  tx: Prisma.TransactionClient,
  card: LeagueCard,
  playerIds: (string | null)[]
) {
  const { teamId, opponentTeamId } = card;
  const existing = { teamId, opponentTeamId };
  if ((teamId && opponentTeamId) || playerIds.length !== LEAGUE_GAME_PLAYER_COUNT) {
    return existing;
  }

  const knownIds = playerIds.filter((id): id is string => id !== null);
  if (new Set(knownIds).size !== knownIds.length) {
    return existing;
  }

  // Verified scores provide individual roster evidence.
  const history = await tx.bowlingScore.groupBy({
    by: ['playerId', 'teamId'],
    where: {
      playerId: { in: knownIds },
      team: { tenantId: card.tenantId },
      isEstimate: false,
      storedImage: {
        id: { not: card.id },
        tenantId: card.tenantId,
        isLeagueGame: true,
        teamId: { not: null },
        opponentTeamId: { not: null }
      }
    }
  });

  const teamsByPlayer = new Map<string, Set<string>>();
  for (const row of history) {
    if (!row.playerId || !row.teamId) continue;
    const teams = teamsByPlayer.get(row.playerId) ?? new Set<string>();
    teams.add(row.teamId);
    teamsByPlayer.set(row.playerId, teams);
  }

  const labeledCards = await tx.storedImage.findMany({
    where: {
      id: { not: card.id },
      tenantId: card.tenantId,
      isLeagueGame: true,
      OR: [{ teamId: { not: null } }, { opponentTeamId: { not: null } }],
      scores: { some: { playerId: { in: knownIds } } }
    },
    select: {
      team: { select: { id: true, tenantId: true } },
      opponentTeam: { select: { id: true, tenantId: true } },
      scores: { select: { gameIndex: true, isEstimate: true, playerId: true, teamId: true } }
    }
  });

  // A complete labeled lineup is evidence even while its scores are estimates.
  const teamsByLineup = new Map<string, Set<string>>();
  for (const labeledCard of labeledCards) {
    const scores = selectLatestScores(labeledCard.scores);
    if (scores.length !== LEAGUE_GAME_PLAYER_COUNT) continue;

    for (const team of [labeledCard.team, labeledCard.opponentTeam]) {
      if (!team || team.tenantId !== card.tenantId) continue;
      const key = lineupKey(scores.filter((score) => {
        const positionalTeam = score.gameIndex < playersPerTeam ? labeledCard.team : labeledCard.opponentTeam;
        return (score.teamId ?? positionalTeam?.id) === team.id;
      }).map((score) => score.playerId));
      if (!key) continue;

      const candidates = teamsByLineup.get(key) ?? new Set<string>();
      candidates.add(team.id);
      teamsByLineup.set(key, candidates);
    }
  }

  const disabled = await tx.teamRosterPlayerStatus.findMany({
    where: {
      playerId: { in: knownIds },
      team: { tenantId: card.tenantId },
      isDisabled: true
    },
    select: { playerId: true, teamId: true }
  });

  const matchLineup = (lineup: (string | null)[]) => {
    const key = lineupKey(lineup);
    if (!key) return null;

    const candidates = new Set(teamsByLineup.get(key));
    const playerTeams = lineup.map((id) => id ? teamsByPlayer.get(id) : undefined);
    if (playerTeams.every((teams) => teams?.size === 1)) {
      const verifiedTeams = new Set(playerTeams.flatMap((teams) => teams ? [...teams] : []));
      if (verifiedTeams.size === 1) {
        for (const team of verifiedTeams) candidates.add(team);
      }
    }
    if (candidates.size !== 1) return null;

    const [candidate] = candidates;
    return disabled.some((status) => status.teamId === candidate && lineup.includes(status.playerId))
      ? null
      : candidate;
  };

  const first = matchLineup(playerIds.slice(0, playersPerTeam));
  const second = matchLineup(playerIds.slice(playersPerTeam));
  if ((first && first === second) ||
      (first && teamId && first !== teamId) ||
      (second && opponentTeamId && second !== opponentTeamId)) {
    return existing;
  }

  return {
    teamId: teamId ?? (first === opponentTeamId ? null : first),
    opponentTeamId: opponentTeamId ?? (second === teamId ? null : second)
  };
}
