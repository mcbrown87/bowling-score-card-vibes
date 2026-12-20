import type { ReactNode } from 'react';

import { AppActivityTracker } from '@/components/AppActivityTracker';
import { ScorecardQueryProvider } from '@/components/ScorecardQueryProvider';
import { AppHeader } from '@/components/AppHeader';
import styles from '@/components/AppHeader.module.css';
import { getAppSession, getAppTenantAccess } from './session';

export default async function ScorecardsLayout({ children }: { children: ReactNode }) {
  const session = await getAppSession();
  if (!session?.user) return <ScorecardQueryProvider key="guest">{children}</ScorecardQueryProvider>;

  const tenantAccess = await getAppTenantAccess();

  return (
    <ScorecardQueryProvider key={JSON.stringify([session.user.id, tenantAccess?.tenantId])}>
      <AppActivityTracker />
      <div className={styles.shell}>
        <AppHeader
          userLabel={`Signed in as ${session.user.name ?? session.user.email}`}
          isAdmin={session.user.role === 'ADMIN'}
          canUpload={tenantAccess?.canEdit ?? false}
        />
        {children}
      </div>
    </ScorecardQueryProvider>
  );
}
