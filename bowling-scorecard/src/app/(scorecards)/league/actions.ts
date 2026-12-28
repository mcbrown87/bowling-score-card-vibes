'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { getAppTenantAccess } from '../session';
import { prisma } from '@/server/db/client';
import { leagueDay } from './leagueDates';

function parseDate(value: FormDataEntryValue | null) {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000')) {
    return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export async function addLeagueSession(formData: FormData) {
  const access = await getAppTenantAccess();
  if (!access?.canEdit) redirect('/league?error=permission');

  const startDate = parseDate(formData.get('startDate'));
  const endValue = formData.get('endDate');
  const endDate = parseDate(endValue);
  if (!startDate || (endValue && !endDate) || (endDate && startDate > endDate)) {
    redirect('/league?error=dates');
  }

  const { tenantId } = access;
  const today = new Date(leagueDay(new Date()));
  let outcome: { id: string } | 'handoff' | 'future' | 'overlap';
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const open = await tx.leagueSession.findFirst({
        where: { tenantId, endDate: null },
        select: { id: true, startDate: true }
      });
      if (open && open.startDate > today) return 'future';
      if (open && startDate <= today) return 'handoff';

      const overlap = await tx.leagueSession.findFirst({
        where: {
          tenantId,
          ...(endDate && { startDate: { lte: endDate } }),
          endDate: { gte: startDate }
        },
        select: { id: true }
      });
      if (overlap) return 'overlap';

      if (open) {
        await tx.leagueSession.update({ where: { id: open.id }, data: { endDate: today } });
      }
      return tx.leagueSession.create({ data: { tenantId, startDate, endDate }, select: { id: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code)) {
      redirect('/league?error=concurrent');
    }
    throw error;
  }
  if (typeof outcome === 'string') redirect('/league?error=' + outcome);

  revalidatePath('/league');
  redirect('/league?session=' + encodeURIComponent(outcome.id));
}

export async function deleteLeagueSession(formData: FormData) {
  const access = await getAppTenantAccess();
  if (!access?.canEdit) redirect('/league?error=permission');

  const id = formData.get('sessionId');
  if (typeof id !== 'string' || !id) redirect('/league');

  await prisma.leagueSession.deleteMany({
    where: { id, tenantId: access.tenantId }
  });

  revalidatePath('/league');
  redirect('/league');
}
