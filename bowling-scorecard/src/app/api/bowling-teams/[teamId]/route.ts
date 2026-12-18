import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';

import { auth } from '@/server/auth';
import { getTenantAccessForSession } from '@/server/auth/tenant';
import { prisma } from '@/server/db/client';
import { normalizeTeamLookupName, normalizeTeamName } from '@/server/services/bowlingTeams';

type RouteContext = { params: { teamId: string } };

export async function PATCH(request: Request, { params }: RouteContext) {
  const session = await auth();
  const access = session?.user?.id ? await getTenantAccessForSession(session) : null;

  if (!access) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!access.canEdit) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === 'string' ? normalizeTeamName(body.name) : '';
  if (!name) {
    return NextResponse.json({ success: false, error: 'Enter a team name' }, { status: 400 });
  }

  try {
    const team = await prisma.bowlingTeam.update({
      where: { id: params.teamId, tenantId: access.tenantId },
      data: { name, normalizedName: normalizeTeamLookupName(name) },
      select: { id: true, name: true }
    });

    return NextResponse.json({ success: true, team });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
      }
      if (error.code === 'P2002') {
        return NextResponse.json({ success: false, error: 'A team with that name already exists' }, { status: 409 });
      }
    }
    return NextResponse.json({ success: false, error: 'Failed to rename team' }, { status: 500 });
  }
}
