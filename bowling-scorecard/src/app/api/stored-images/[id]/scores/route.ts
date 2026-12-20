import { syncBeerFrames } from '@/server/services/beerFrames';
import { NextResponse } from 'next/server';

import { auth } from '@/server/auth';
import { getTenantAccessForSession } from '@/server/auth/tenant';
import { prisma } from '@/server/db/client';
import {
  lockLeagueGameSource,
  syncLeagueGameResult
} from '@/server/services/leagueGameResults';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: {
    id: string;
  };
};

// Remove all score estimates for a stored image
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const storedImageId = context.params.id;

  try {
    const tenantAccess = await getTenantAccessForSession(session);

    if (!tenantAccess) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!tenantAccess.canEdit) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const storedImage = await prisma.storedImage.findUnique({
      where: { id: storedImageId },
      select: { id: true, tenantId: true }
    });

    if (!storedImage || storedImage.tenantId !== tenantAccess.tenantId) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const deleted = await prisma.$transaction(async (tx) => {
      await lockLeagueGameSource(tx, storedImageId);
      const result = await tx.bowlingScore.deleteMany({
        where: { storedImageId }
      });
      await syncLeagueGameResult(tx, storedImageId);
      await syncBeerFrames(tx, storedImageId);
      return result;
    });

    return NextResponse.json({
      success: true,
      deleted: deleted.count
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to clear scores' },
      { status: 500 }
    );
  }
}
