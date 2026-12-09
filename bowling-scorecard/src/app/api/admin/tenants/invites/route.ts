import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/server/auth/admin';
import { hashInvite } from '@/server/auth/invite';
import { prisma } from '@/server/db/client';

const requestSchema = z.object({ tenantId: z.string().min(1) });

export async function POST(request: Request) {
  const { session, isAdmin } = await requireAdmin();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Select a tenant.' }, { status: 400 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: parsed.data.tenantId },
    select: { id: true }
  });
  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found.' }, { status: 404 });
  }

  const origin = process.env.NEXTAUTH_URL;
  if (!origin) {
    return NextResponse.json({ error: 'The public app URL is not configured.' }, { status: 500 });
  }

  const token = randomBytes(32).toString('base64url');
  const url = new URL('/signup', origin);
  url.searchParams.set('invite', token);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

  await prisma.tenantInvite.create({
    data: { tokenHash: hashInvite(token), tenantId: tenant.id, expiresAt }
  });

  return NextResponse.json({ url: url.href, expiresAt }, {
    status: 201,
    headers: { 'Cache-Control': 'no-store' }
  });
}
