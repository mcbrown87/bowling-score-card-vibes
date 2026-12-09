import { Prisma, TenantMembershipRole } from '@prisma/client';
import { NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { z } from 'zod';

import { prisma } from '@/server/db/client';
import { ensurePersonalTenantForUser } from '@/server/auth/tenant';

import { hashInvite, inviteTokenSchema, unavailableInvite } from '@/server/auth/invite';

const signupSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  password: z.string().min(8),
  invite: inviteTokenSchema.optional()
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password, name, invite } = await signupSchema.parseAsync(body);

    const existingUser = await prisma.user.findUnique({ where: { email } });

    if (existingUser) {
      return NextResponse.json({ error: 'Email already registered.' }, { status: 409 });
    }

    const passwordHash = await hash(password, 12);

    const created = await prisma.$transaction(async (tx) => {
      if (invite) {
        const tokenHash = hashInvite(invite);
        const now = new Date();
        const claim = await tx.tenantInvite.updateMany({
          where: { tokenHash, redeemedAt: null, expiresAt: { gt: now } },
          data: { redeemedAt: now }
        });
        if (!claim.count) {
          return false;
        }

        const { tenantId } = await tx.tenantInvite.findUniqueOrThrow({ where: { tokenHash } });
        await tx.user.create({
          data: {
            email,
            name,
            passwordHash,
            activeTenantId: tenantId,
            tenantMemberships: { create: { tenantId, role: TenantMembershipRole.MEMBER } }
          }
        });
        return true;
      }

      const user = await tx.user.create({
        data: {
          email,
          name,
          passwordHash
        },
        select: {
          id: true,
          email: true,
          name: true
        }
      });

      await ensurePersonalTenantForUser(tx, user);
      return true;
    });

    if (!created) {
      return NextResponse.json({ error: unavailableInvite }, { status: 410 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Email already registered.' }, { status: 409 });
    }
    console.error('[SIGNUP_ERROR]', error instanceof Error ? error.name : 'Unknown error');
    return NextResponse.json({ error: 'Unable to create account.' }, { status: 400 });
  }
}
