import { syncBeerFrames } from '@/server/services/beerFrames';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { auth } from '@/server/auth';
import { getTenantAccessForSession } from '@/server/auth/tenant';
import { prisma } from '@/server/db/client';
import { deleteObject } from '@/server/storage/client';
import { findOrCreateTeamForName } from '@/server/services/bowlingTeams';
import { syncLeagueGameResult } from '@/server/services/leagueGameResults';
import { canAssignStoredImageTeams, serializeStoredImage, storedImageInclude } from '@/server/serializers/storedImage';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: {
    id: string;
  };
};

const teamAssignmentSchema = z
  .object({
    teamId: z.string().nullable().optional(),
    teamName: z.string().optional(),
    opponentTeamId: z.string().nullable().optional(),
    opponentTeamName: z.string().optional(),
    isLeagueGame: z.boolean().optional()
  })
  .refine(
    (value) =>
      value.teamId !== undefined ||
      value.teamName !== undefined ||
      value.opponentTeamId !== undefined ||
      value.opponentTeamName !== undefined ||
      value.isLeagueGame !== undefined,
    {
      message: 'A team assignment or league-game setting is required'
    }
  );

const findTenantTeam = async (teamId: string, tenantId: string) => {
  const team = await prisma.bowlingTeam.findUnique({
    where: { id: teamId },
    select: { id: true, tenantId: true }
  });

  return team?.tenantId === tenantId ? team : null;
};

export async function PATCH(request: Request, context: RouteContext) {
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
      select: {
        id: true,
        tenantId: true,
        teamId: true,
        opponentTeamId: true,
        _count: { select: { scores: true } },
        llmRequests: storedImageInclude.llmRequests
      }
    });

    if (!storedImage || storedImage.tenantId !== tenantAccess.tenantId) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const parsed = teamAssignmentSchema.parse(await request.json());

    const setsTeam = parsed.teamId !== undefined || parsed.teamName !== undefined ||
      parsed.opponentTeamId !== undefined || parsed.opponentTeamName !== undefined;
    if (setsTeam && !canAssignStoredImageTeams(storedImage._count.scores, storedImage.llmRequests)) {
      return NextResponse.json(
        { success: false, error: 'Wait for the score estimate before assigning teams' },
        { status: 409 }
      );
    }

    let teamId = storedImage.teamId;
    let opponentTeamId = storedImage.opponentTeamId;

    if (typeof parsed.teamId === 'string') {
      const team = await findTenantTeam(parsed.teamId, tenantAccess.tenantId);
      if (!team) {
        return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
      }
      teamId = team.id;
    } else if (parsed.teamId === null) {
      teamId = null;
    } else if (typeof parsed.teamName === 'string') {
      const team = await findOrCreateTeamForName(
        prisma,
        tenantAccess.tenantId,
        tenantAccess.userId,
        parsed.teamName
      );
      teamId = team?.id ?? null;
    }

    if (typeof parsed.opponentTeamId === 'string') {
      const team = await findTenantTeam(parsed.opponentTeamId, tenantAccess.tenantId);
      if (!team) {
        return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
      }
      opponentTeamId = team.id;
    } else if (parsed.opponentTeamId === null) {
      opponentTeamId = null;
    } else if (typeof parsed.opponentTeamName === 'string') {
      const team = await findOrCreateTeamForName(
        prisma,
        tenantAccess.tenantId,
        tenantAccess.userId,
        parsed.opponentTeamName
      );
      opponentTeamId = team?.id ?? null;
    }

    if (teamId && opponentTeamId && teamId === opponentTeamId) {
      return NextResponse.json(
        { success: false, error: 'League games require two different teams' },
        { status: 400 }
      );
    }

    const data = {
      ...(parsed.teamId !== undefined || parsed.teamName !== undefined ? { teamId } : {}),
      ...(parsed.opponentTeamId !== undefined || parsed.opponentTeamName !== undefined
        ? { opponentTeamId }
        : {}),
      ...(parsed.isLeagueGame !== undefined ? { isLeagueGame: parsed.isLeagueGame } : {})
    };

    const responseImage = await prisma.$transaction(async (tx) => {
      const updated = await tx.storedImage.update({
        where: { id: storedImage.id },
        data,
        include: storedImageInclude
      });

      const isLeagueGame = parsed.isLeagueGame ?? updated.isLeagueGame;
      if (isLeagueGame && updated.teamId && updated.opponentTeamId) {
        const scores = await tx.bowlingScore.findMany({
          where: { storedImageId: updated.id },
          select: { id: true, gameIndex: true, teamId: true }
        });
        const assignedScoreIds = scores.reduce<Record<string, string[]>>((assignments, score) => {
          const assignedTeamId =
            storedImage.teamId && score.teamId === storedImage.teamId
              ? updated.teamId
              : storedImage.opponentTeamId && score.teamId === storedImage.opponentTeamId
                ? updated.opponentTeamId
                : score.teamId ??
                  (score.gameIndex < 4 ? updated.teamId : updated.opponentTeamId);
          if (
            typeof assignedTeamId === 'string' &&
            (assignedTeamId === updated.teamId || assignedTeamId === updated.opponentTeamId)
          ) {
            (assignments[assignedTeamId] ??= []).push(score.id);
          }
          return assignments;
        }, {});

        for (const [assignedTeamId, scoreIds] of Object.entries(assignedScoreIds)) {
          await tx.bowlingScore.updateMany({
            where: { id: { in: scoreIds } },
            data: { teamId: assignedTeamId }
          });
        }
      } else if (parsed.isLeagueGame === false) {
        await tx.bowlingScore.updateMany({
          where: { storedImageId: updated.id },
          data: { teamId: null }
        });
      }

      await syncLeagueGameResult(tx, updated.id);
      await syncBeerFrames(tx, updated.id);
      return (
        (await tx.storedImage.findUnique({
          where: { id: updated.id },
          include: storedImageInclude
        })) ?? updated
      );
    });

    return NextResponse.json({
      success: true,
      storedImage: serializeStoredImage(responseImage)
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: error.errors.map((issue) => issue.message).join('; ') },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update image team'
      },
      { status: 500 }
    );
  }
}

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
      select: {
        id: true,
        tenantId: true,
        bucket: true,
        objectKey: true
      }
    });

    if (!storedImage || storedImage.tenantId !== tenantAccess.tenantId) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    // Delete the object from storage first; swallow 404 from storage
    if (storedImage.objectKey) {
      try {
        await deleteObject({ Key: storedImage.objectKey });
      } catch (error) {
        // Continue even if the object is already missing; we still remove DB rows
        console.warn('Failed to delete storage object', error);
      }
    }

    await prisma.storedImage.delete({
      where: { id: storedImage.id }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to delete image' },
      { status: 500 }
    );
  }
}
