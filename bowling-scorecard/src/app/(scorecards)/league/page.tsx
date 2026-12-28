import Link from 'next/link';
import { redirect } from 'next/navigation';

import { prisma } from '@/server/db/client';
import { getAppTenantAccess } from '../session';
import { addLeagueSession } from './actions';
import { DeleteLeagueSessionForm } from './DeleteLeagueSessionForm';
import { LeagueSessionSelect } from './LeagueSessionSelect';
import styles from './league.module.css';
import { leagueDay, leagueDayStart, leagueTimeZone } from './leagueDates';

const displayDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const displayGameDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: leagueTimeZone });
const formatRange = ({ startDate, endDate }: { startDate: Date; endDate: Date | null }) =>
  endDate ? displayDate.formatRange(startDate, endDate) : displayDate.format(startDate) + ' onward';
const dateKey = (date: Date) => date.toISOString().slice(0, 10);

export default async function LeaguePage({
  searchParams
}: {
  searchParams?: { session?: string; error?: string };
}) {
  const access = await getAppTenantAccess();
  if (!access) redirect('/login');

  const { tenantId, canEdit } = access;
  const today = leagueDay(new Date());
  const sessions = await prisma.leagueSession.findMany({
    where: { tenantId },
    orderBy: [{ startDate: 'desc' }, { endDate: 'desc' }]
  });
  const activeSession = sessions.find(({ startDate, endDate }) =>
    dateKey(startDate) <= today && (!endDate || dateKey(endDate) >= today)
  );
  const selected = sessions.find(({ id }) => id === searchParams?.session) ?? activeSession ?? sessions[0];
  const games = selected ? await prisma.storedImage.findMany({
    where: {
      tenantId,
      isLeagueGame: true,
      createdAt: {
        gte: leagueDayStart(selected.startDate),
        ...(selected.endDate && { lt: leagueDayStart(selected.endDate, 1) })
      }
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      createdAt: true,
      team: { select: { id: true, name: true } },
      opponentTeam: { select: { id: true, name: true } },
      leagueGameResult: { select: { teamPoints: true, opponentPoints: true, teamScore: true, opponentScore: true } }
    }
  }) : [];

  type MatchGame = {
    id: string;
    points: number | undefined;
    opponentPoints: number | undefined;
    score: number | undefined;
    opponentScore: number | undefined;
  };
  type Match = {
    date: Date;
    opponent: string;
    points: number;
    opponentPoints: number;
    games: MatchGame[];
  };
  const standings = new Map<string, { name: string; points: number; matches: Map<string, Match[]> }>();
  for (const game of games) {
    const result = game.leagueGameResult;
    for (const side of ['team', 'opponent'] as const) {
      const isPrimary = side === 'team';
      const team = isPrimary ? game.team : game.opponentTeam;
      const opponent = isPrimary ? game.opponentTeam : game.team;
      if (!team) continue;

      const points = isPrimary ? result?.teamPoints : result?.opponentPoints;
      const opponentPoints = isPrimary ? result?.opponentPoints : result?.teamPoints;
      const standing = standings.get(team.id) ?? { name: team.name, points: 0, matches: new Map() };
      standings.set(team.id, standing);
      standing.points += points ?? 0;

      const key = leagueDay(game.createdAt) + '/' + (opponent?.id ?? game.id);
      const series = standing.matches.get(key) ?? [];
      standing.matches.set(key, series);
      let match = series[series.length - 1];
      if (!match || match.games.length === 3) {
        match = { date: game.createdAt, opponent: opponent?.name ?? 'Unknown opponent', points: 0, opponentPoints: 0, games: [] };
        series.push(match);
      }
      match.points += points ?? 0;
      match.opponentPoints += opponentPoints ?? 0;
      match.games.push({
        id: game.id,
        points,
        opponentPoints,
        score: isPrimary ? result?.teamScore : result?.opponentScore,
        opponentScore: isPrimary ? result?.opponentScore : result?.teamScore
      });
    }
  }

  const rankedTeams = [...standings.entries()].sort(([, a], [, b]) =>
    b.points - a.points || a.name.localeCompare(b.name)
  );

  return (
    <main className={styles.page}>
      <h1>League</h1>
      {canEdit && (
        <form className={styles.form} action={addLeagueSession}>
          <label>Start date<input type="date" name="startDate" defaultValue={today} required /></label>
          <label>End date (optional)<input type="date" name="endDate" /></label>
          <button type="submit">Add league session</button>
        </form>
      )}
      {canEdit && <p className={styles.hint}>Leave the end date blank to keep a session open. Adding another session closes the open session today (Eastern time).</p>}
      {searchParams?.error === 'handoff' && <p role="alert">Start the new session after today (Eastern time). The open session will include today when it closes.</p>}
      {searchParams?.error === 'future' && <p role="alert">The open session starts in the future, so it cannot end today.</p>}
      {searchParams?.error === 'dates' && <p role="alert">Enter a valid start date. If you enter an end date, it must be on or after the start date.</p>}
      {searchParams?.error === 'overlap' && <p role="alert">Those dates overlap an existing league session. Choose a date range that does not share any days with it.</p>}
      {searchParams?.error === 'concurrent' && <p role="alert">League sessions changed while saving. Check the current date ranges and try again.</p>}
      {searchParams?.error === 'permission' && <p role="alert">Only workspace owners can manage league sessions.</p>}
      <p className={styles.hint}>Matches group up to three games against the same opponent by upload date (Eastern time). Both session dates are included.</p>

      {selected ? (
        <>
          <div className={styles.sessionControls}>
            <LeagueSessionSelect
              selectedId={selected.id}
              options={sessions.map((session) => ({ id: session.id, label: formatRange(session) }))}
            />
            {canEdit && (
              <DeleteLeagueSessionForm
                key={selected.id}
                id={selected.id}
                dateRange={formatRange(selected)}
              />
            )}
          </div>
          <section className={styles.panel} key={selected.id} aria-labelledby="standings-heading">
            <h2 id="standings-heading">Team standings</h2>
            {rankedTeams.length === 0 && <p>No teams have league scorecards in this date range.</p>}
            {rankedTeams.map(([id, team]) => (
              <details className={styles.team} key={id}>
                <summary>
                  <span>{team.name}</span>
                  <strong>{team.points} pts</strong>
                </summary>
                <div className={styles.matches}>
                  {[...team.matches.values()].flat()
                    .sort((a, b) => b.date.getTime() - a.date.getTime())
                    .map((match) => {
                      const hasPoints = match.games.some((game) => game.points !== undefined);
                      return (
                        <details className={styles.match} key={match.games[0].id}>
                          <summary>
                            <span>
                              vs. {match.opponent}
                              <small>
                                {displayGameDate.format(match.date)} · {match.games.length}/3 games
                                {hasPoints && match.games.some((game) => game.points === undefined) && ' · Points pending'}
                              </small>
                            </span>
                            <strong>{hasPoints ? match.points + '–' + match.opponentPoints + ' pts' : 'Points pending'}</strong>
                          </summary>
                          <ol className={styles.games}>
                            {match.games.map((game, index) => (
                              <li key={game.id}>
                                <Link href={'/library?imageId=' + game.id}>Game {index + 1}</Link>
                                {game.points === undefined ? <span>Points pending</span> : (
                                  <span>{game.score}–{game.opponentScore} pins · {game.points}–{game.opponentPoints} pts</span>
                                )}
                              </li>
                            ))}
                          </ol>
                        </details>
                      );
                    })}
                </div>
              </details>
            ))}
          </section>
        </>
      ) : <p>No league sessions yet.</p>}
    </main>
  );
}
