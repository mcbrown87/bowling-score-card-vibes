import { PrismaAdapter } from '@auth/prisma-adapter';
import { UserRole } from '@prisma/client';
import type { Adapter } from 'next-auth/adapters';
import type { NextAuthOptions } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import { compare } from 'bcryptjs';
import { z } from 'zod';

import { prisma } from '../db/client';
import { ensurePersonalTenantForUser } from './tenant';

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

export const authConfig: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as Adapter,
  session: {
    strategy: 'jwt'
  },
  jwt: {
    maxAge: 60 * 60 * 24 * 30 // 30 days
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === 'google') {
        const email = (profile as { email?: string })?.email ?? user.email;
        const emailVerified =
          (profile as { email_verified?: boolean | string | undefined })?.email_verified;

        // Require a verified Google email
        if (!email || emailVerified === false) {
          return false;
        }

        const existingUser = await prisma.user.findUnique({
          where: { email }
        });

        if (existingUser) {
          await ensurePersonalTenantForUser(prisma, existingUser);

          await prisma.account.upsert({
            where: {
              provider_providerAccountId: {
                provider: account.provider,
                providerAccountId: account.providerAccountId
              }
            },
            create: {
              userId: existingUser.id,
              type: account.type,
              provider: account.provider,
              providerAccountId: account.providerAccountId,
              accessToken: account.access_token,
              refreshToken: account.refresh_token,
              expiresAt:
                account.expires_at !== null && account.expires_at !== undefined
                  ? Number(account.expires_at)
                  : null,
              tokenType: account.token_type ?? null,
              scope: account.scope ?? null,
              idToken: account.id_token ?? null,
              sessionState: account.session_state ?? null
            },
            update: {
              accessToken: account.access_token,
              refreshToken: account.refresh_token,
              expiresAt:
                account.expires_at !== null && account.expires_at !== undefined
                  ? Number(account.expires_at)
                  : null,
              tokenType: account.token_type ?? null,
              scope: account.scope ?? null,
              idToken: account.id_token ?? null,
              sessionState: account.session_state ?? null
            }
          });
        }
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.email = user.email;
        token.name = user.name ?? user.email ?? null;
        token.role = user.role ?? UserRole.USER;
      } else if (token.email) {
        const existingUser = await prisma.user.findUnique({
          where: { email: token.email as string },
          select: { role: true, name: true }
        });
        token.role = existingUser?.role ?? UserRole.USER;
        token.name = existingUser?.name ?? token.name ?? token.email;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = (token.id as string) ?? token.sub ?? '';
        if (token.email) session.user.email = token.email as string;
        if (token.name) session.user.name = token.name as string;
        session.user.role = (token.role as UserRole) ?? UserRole.USER;
      }
      return session;
    }
  },
  events: {
    async signIn({ user }) {
      const signedInAt = new Date();
      await prisma.user.updateMany({
        where: {
          id: user.id,
          OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: signedInAt } }]
        },
        data: { lastLoginAt: signedInAt }
      });
    },
    async createUser({ user }) {
      if (user.email) {
        await ensurePersonalTenantForUser(prisma, {
          id: user.id,
          email: user.email,
          name: user.name
        });
      }
    }
  },
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID ?? '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? ''
    }),
    Credentials({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' }
      },
      authorize: async (rawCredentials) => {
        const credentials = await credentialsSchema.safeParseAsync(rawCredentials);
        if (!credentials.success) {
          return null;
        }
        const user = await prisma.user.findUnique({
          where: { email: credentials.data.email }
        });

        if (!user?.passwordHash) {
          return null;
        }

        const isValidPassword = await compare(credentials.data.password, user.passwordHash);

        if (!isValidPassword) {
          return null;
        }

        return user;
      }
    })
  ],
  pages: {
    signIn: '/login'
  }
};
