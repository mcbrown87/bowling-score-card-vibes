import { NextResponse } from 'next/server';

import { auth } from '@/server/auth';
import { getTenantAccessForSession } from '@/server/auth/tenant';
import { prisma } from '@/server/db/client';
import { getActiveEstimate, serializeStoredImage, storedImageInclude } from '@/server/serializers/storedImage';

const STORED_IMAGE_LIMIT = Number(process.env.STORED_IMAGE_LIMIT ?? '50');
const DEFAULT_PAGE_SIZE = Number.isNaN(STORED_IMAGE_LIMIT) ? 50 : Math.max(1, STORED_IMAGE_LIMIT);

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized' },
      {
        status: 401
      }
    );
  }

  try {
    const tenantAccess = await getTenantAccessForSession(session);

    if (!tenantAccess) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const requestedPage = Number.parseInt(searchParams.get('page') ?? '1', 10);
    const requestedPageSize = Number.parseInt(
      searchParams.get('pageSize') ?? String(DEFAULT_PAGE_SIZE),
      10
    );
    const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    const pageSize =
      Number.isFinite(requestedPageSize) && requestedPageSize > 0
        ? requestedPageSize
        : DEFAULT_PAGE_SIZE;
    const skip = (page - 1) * pageSize;

    const totalImages = await prisma.storedImage.count({
      where: { tenantId: tenantAccess.tenantId }
    });

    const images = await prisma.storedImage.findMany({
      where: { tenantId: tenantAccess.tenantId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: pageSize,
      include: storedImageInclude
    });

    const averages = new Map<string, Promise<number | null>>();
    const serializedImages = await Promise.all(images.map(async (image) => {
      const serialized = serializeStoredImage(image);
      const active = getActiveEstimate(image);
      if (active?.status !== 'pending' || !serialized.estimateProgress) return serialized;

      // An image can be classified as a league game after scoring finishes.
      const key = JSON.stringify([active.provider, active.model, active.promptId]);
      let average = averages.get(key);
      if (!average) {
        average = prisma.lLMRequest.findMany({
          where: {
            status: 'succeeded',
            durationMs: { gt: 0 },
            provider: active.provider,
            OR: [
              { model: active.model },
              ...(active.model ? [{ rawRequest: { path: ['providerModel'], equals: active.model } }] : [])
            ],
            promptId: active.promptId,
            storedImage: { tenantId: tenantAccess.tenantId }
          },
          orderBy: { completedAt: 'desc' },
          take: 20,
          select: { durationMs: true }
        }).then((samples) => samples.length >= 3
          ? Math.round(samples.reduce((total, sample) => total + (sample.durationMs ?? 0), 0) / samples.length)
          : null
        );
        averages.set(key, average);
      }

      serialized.estimateProgress.expectedDurationMs = await average;
      return serialized;
    }));

    return NextResponse.json({
      success: true,
      page,
      pageSize,
      totalImages,
      totalPages: Math.max(1, Math.ceil(totalImages / pageSize)),
      canEdit: tenantAccess.canEdit,
      images: serializedImages
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to load images' },
      { status: 500 }
    );
  }
}
