import Link from 'next/link';

import { PlayerGamesBrowser } from '@/components/PlayerGamesBrowser';
import { getAppSession } from '@/app/(scorecards)/session';
import { getLeagueSessionFilters } from '../league/sessionFilters';

export default async function TeamsPage() {
  const session = await getAppSession();

  if (!session?.user) {
    return (
      <main className="auth-required">
        <div className="auth-card">
          <h1>Welcome to Bowling Scorecard Vibes</h1>
          <p>Sign in or create an account to save your scorecards and unlock personalized features.</p>
          <div className="auth-links">
            <Link href="/login">Log in</Link> · <Link href="/signup">Sign up</Link>
          </div>
        </div>
      </main>
    );
  }

  const leagueSessions = await getLeagueSessionFilters();

  return (
    <main>
      <div style={{ padding: '0 16px 16px', maxWidth: '1200px', margin: '0 auto' }}>
        <PlayerGamesBrowser
          leagueSessions={leagueSessions}
          mode="teams"
          showScoreEstimateStatus={process.env.SHOW_SCORE_ESTIMATE_STATUS === 'true'}
        />
      </div>
    </main>
  );
}
