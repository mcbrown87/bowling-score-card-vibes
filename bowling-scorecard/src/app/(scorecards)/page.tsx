import Link from 'next/link';
import { redirect } from 'next/navigation';

import BowlingApp from '@/components/BowlingApp';
import { getAppSession, getAppTenantAccess } from '@/app/(scorecards)/session';

export default async function HomePage() {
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

  const tenantAccess = await getAppTenantAccess();
  if (tenantAccess && !tenantAccess.canEdit) {
    redirect('/library');
  }

  return (
    <main>
      <BowlingApp initialCanEditTenant={tenantAccess?.canEdit ?? false} />
    </main>
  );
}
