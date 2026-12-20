import { auth } from '@/server/auth';
import { prisma } from '@/server/db/client';
import { ACTIVITY_INTERVAL_MS } from '@/utils/activity';

export async function POST(request: Request) {
  if (request.headers.get('x-app-activity') !== '1') {
    return new Response(null, { status: 403 });
  }

  const session = await auth();
  if (!session?.user?.id) {
    return new Response(null, { status: 401 });
  }

  const now = new Date();
  await prisma.user.updateMany({
    where: {
      id: session.user.id,
      OR: [
        { lastActiveAt: null },
        { lastActiveAt: { lte: new Date(now.getTime() - ACTIVITY_INTERVAL_MS) } }
      ]
    },
    data: { lastActiveAt: now }
  });

  return new Response(null, { status: 204 });
}
