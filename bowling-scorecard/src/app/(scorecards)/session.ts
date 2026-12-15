import { cache } from 'react';

import { auth } from '@/server/auth';
import { getTenantAccessForSession } from '@/server/auth/tenant';

export const getAppSession = cache(auth);

export const getAppTenantAccess = cache(async () => {
  const session = await getAppSession();
  return session?.user ? getTenantAccessForSession(session) : null;
});
