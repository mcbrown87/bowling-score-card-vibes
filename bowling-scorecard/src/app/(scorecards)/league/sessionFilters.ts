import { prisma } from '@/server/db/client';
import { getAppTenantAccess } from '../session';
import { formatLeagueRange, leagueDayStart } from './leagueDates';

export async function getLeagueSessionFilters() {
  const access = await getAppTenantAccess();
  if (!access) return [];

  const sessions = await prisma.leagueSession.findMany({
    where: { tenantId: access.tenantId },
    orderBy: [{ startDate: 'desc' }, { endDate: 'desc' }],
    select: { id: true, startDate: true, endDate: true }
  });

  return sessions.map((session) => ({
    id: session.id,
    label: formatLeagueRange(session),
    startsAt: leagueDayStart(session.startDate).getTime(),
    endsBefore: session.endDate ? leagueDayStart(session.endDate, 1).getTime() : null
  }));
}
