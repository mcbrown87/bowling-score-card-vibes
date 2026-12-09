import type { Metadata } from 'next';
import Link from 'next/link';

import { redirect } from 'next/navigation';

import { SignupForm } from '@/components/auth/SignupForm';
import { auth } from '@/server/auth';

import { hashInvite, inviteTokenSchema, unavailableInvite } from '@/server/auth/invite';
import { prisma } from '@/server/db/client';

export const metadata: Metadata = { referrer: 'no-referrer' };

export default async function SignupPage({
  searchParams
}: {
  searchParams: { invite?: string | string[] };
}) {
  const session = await auth();

  if (session?.user) {
    redirect('/');
  }

  const token = inviteTokenSchema.safeParse(searchParams.invite);
  const invite = token.success
    ? await prisma.tenantInvite.findFirst({
        where: { tokenHash: hashInvite(token.data), redeemedAt: null, expiresAt: { gt: new Date() } },
        select: { tenant: { select: { name: true } } }
      })
    : null;

  if (searchParams.invite !== undefined && !invite) {
    return <main className="auth-page"><p>{unavailableInvite}</p></main>;
  }

  return (
    <main className="auth-page">
      <div>
        <SignupForm invite={token.success ? token.data : undefined} tenantName={invite?.tenant.name} />
        <p className="auth-links">
          Already have an account? <Link href="/login">Log in</Link>
        </p>
      </div>
    </main>
  );
}
