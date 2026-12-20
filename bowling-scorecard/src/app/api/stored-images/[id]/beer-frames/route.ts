import { NextResponse } from 'next/server';
import { z } from 'zod';

import { auth } from '@/server/auth';
import { getTenantAccessForSession } from '@/server/auth/tenant';
import { prisma } from '@/server/db/client';
import { lockLeagueGameSource } from '@/server/services/leagueGameResults';
import { logger } from '@/server/utils/logger';

const beerFrameSchema = z.object({
  frameNumber: z.number().int().min(1).max(10),
  gameIndex: z.number().int().min(0).max(2147483647),
  teamId: z.string().min(1).nullable(),
  playerId: z.string().min(1).nullable(),
  playerName: z.string().nullable()
});

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const access = await getTenantAccessForSession(session);
    if (!access) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (!access.canEdit) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const parsed = beerFrameSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid beer frame' }, { status: 400 });
    }

    const storedImageId = params.id;
    const { frameNumber, gameIndex } = parsed.data;
    const boughtAt = await prisma.$transaction(async (tx) => {
      await lockLeagueGameSource(tx, storedImageId);
      const beerFrame = await tx.beerFrame.findFirst({
        where: {
          ...parsed.data,
          storedImageId,
          storedImage: { tenantId: access.tenantId }
        },
        select: { boughtAt: true }
      });
      if (!beerFrame) return null;
      if (beerFrame.boughtAt) return beerFrame.boughtAt;

      const updated = await tx.beerFrame.update({
        where: { storedImageId_frameNumber_gameIndex: { storedImageId, frameNumber, gameIndex } },
        data: { boughtAt: new Date() },
        select: { boughtAt: true }
      });
      return updated.boughtAt;
    });

    if (!boughtAt) {
      return NextResponse.json(
        { success: false, error: 'This beer frame is no longer available. Refresh the scorecards and try again.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, boughtAt: boughtAt.toISOString() });
  } catch (error) {
    logger.error('Failed to record beer-frame purchase', error);
    return NextResponse.json({ success: false, error: 'Could not record the purchase.' }, { status: 500 });
  }
}
