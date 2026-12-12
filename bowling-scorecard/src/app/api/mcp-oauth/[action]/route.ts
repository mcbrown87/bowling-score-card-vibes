import { auth } from '@/server/auth';
import { prisma } from '@/server/db/client';
import { digest, equal, mcpConfig, offlineScope, privateHeaders, randomToken, renewableScope, scope, signForm } from '@/server/mcp/config';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

type Config = NonNullable<ReturnType<typeof mcpConfig>>;
type Context = { params: { action: string } };
const base = '/api/mcp-oauth/';
const accessTokenLifetime = 3600;
const refreshTokenLifetime = 30 * 24 * 60 * 60_000;
const nonce = /^[A-Za-z0-9_-]{43}$/;
const oauthError = (error: string, status = 400) =>
  Response.json({ error }, { status, headers: privateHeaders });

const escape = (value: string) => value.replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!
);

const consentSchema = z.object({
  userId: z.string(),
  tenantId: z.string(),
  expires: z.number(),
  state: z.string().max(1024),
  offlineAccess: z.boolean().default(false),
  challenge: z.string().regex(nonce),
  action: z.enum(['authorize', 'connections']),
  resource: z.string(),
  clientId: z.string(),
  redirectUri: z.string()
});

function callback(config: Config, state: string, result: Record<string, string>) {
  const url = new URL(config.redirectUri);
  for (const [key, value] of Object.entries({ ...result, state, iss: config.origin })) {
    url.searchParams.set(key, value);
  }
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: url.href } });
}

async function activeMembership(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { activeTenantId: true }
  });
  if (!user?.activeTenantId) return null;
  return prisma.tenantMembership.findUnique({
    where: { tenantId_userId: { tenantId: user.activeTenantId, userId } },
    select: { tenantId: true, tenant: { select: { name: true } } }
  });
}

export async function GET(request: Request, { params: { action } }: Context) {
  const config = mcpConfig();
  if (!config || (action !== 'authorize' && action !== 'connections')) return oauthError('not_found', 404);
  const query = new URL(request.url).searchParams;
  const state = query.get('state') ?? '';
  const challenge = query.get('code_challenge') ?? '';
  let offlineAccess = false;
  if (action === 'authorize') {
    if ([...query.keys()].some((key) => query.getAll(key).length > 1) ||
        query.get('client_id') !== config.clientId ||
        query.get('redirect_uri') !== config.redirectUri || state.length > 1024) {
      return oauthError('invalid_request');
    }
    if (query.get('response_type') !== 'code' ||
        query.get('code_challenge_method') !== 'S256' || !nonce.test(challenge)) {
      return callback(config, state, { error: 'invalid_request' });
    }
    const requestedScopes = (query.get('scope') ?? scope).split(' ');
    if (!requestedScopes.includes(scope) ||
        requestedScopes.some((value) => value !== scope && value !== offlineScope)) {
      return callback(config, state, { error: 'invalid_scope' });
    }
    offlineAccess = requestedScopes.includes(offlineScope);
    if (query.get('resource') !== config.resource) {
      return callback(config, state, { error: 'invalid_target' });
    }
  }

  const session = await auth();
  if (!session?.user?.id) {
    const login = new URL('/login', config.origin);
    login.searchParams.set('callbackUrl', base + action + (query.size ? '?' + query.toString() : ''));
    return new Response(null, { status: 303, headers: { ...privateHeaders, Location: login.href } });
  }

  const membership = action === 'authorize' ? await activeMembership(session.user.id) : null;
  if (action === 'authorize' && !membership) return callback(config, state, { error: 'access_denied' });
  const payload = Buffer.from(JSON.stringify({
    action, state, offlineAccess, challenge: membership ? challenge : randomToken(),
    userId: session.user.id, tenantId: membership?.tenantId ?? '',
    expires: Date.now() + 10 * 60_000, resource: config.resource,
    clientId: config.clientId, redirectUri: config.redirectUri
  })).toString('base64url');
  const title = membership ? 'Connect Bowling Scorecard' : 'MCP connections';
  const description = membership
    ? `<p class="auth-copy">${escape(session.user.email ?? session.user.id)} can share their saved scorecards, scores, teams, players, and league results in <strong>${escape(membership.tenant.name)}</strong> with the configured MCP client. Access ${offlineAccess ? 'can renew automatically for up to 30 days' : 'lasts one hour'}.</p>`
    : '<p class="auth-copy">Revoke all MCP access granted by this account.</p>';
  const buttons = membership
    ? '<button name="decision" value="approve">Allow read access</button> <button class="auth-secondary" name="decision" value="deny">Deny</button>'
    : '<button name="decision" value="revoke">Revoke all connections</button>';
  const formTargets = membership ? `'self' ${new URL(config.redirectUri).origin}` : "'self'";
  return new Response(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#060b1f">
    <title>${title}</title>
    <link rel="stylesheet" href="/styles/auth.css">
  </head>
  <body>
    <main class="auth-page">
      <form class="auth-form" method="post" action="${base + action}">
        <h1>${title}</h1>
        ${description}
        <input type="hidden" name="payload" value="${payload}">
        <input type="hidden" name="signature" value="${signForm(config.secret, payload)}">
        ${buttons}
      </form>
    </main>
  </body>
</html>`, {
    headers: {
      ...privateHeaders, 'Referrer-Policy': 'same-origin', 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; style-src 'self'; frame-ancestors 'none'; form-action ${formTargets}; base-uri 'none'`
    }
  });
}

function tokenResponse(token: string, grantedScope: string, refreshToken?: string) {
  return Response.json({
    access_token: token, token_type: 'Bearer', expires_in: accessTokenLifetime, scope: grantedScope,
    ...(refreshToken && { refresh_token: refreshToken })
  }, { headers: privateHeaders });
}

async function exchange(form: URLSearchParams, config: Config) {
  const grantType = form.get('grant_type');
  if (grantType !== 'authorization_code' && grantType !== 'refresh_token') {
    return oauthError('unsupported_grant_type');
  }
  if (form.get('client_id') !== config.clientId || form.has('client_secret')) return oauthError('invalid_client');
  const resource = form.get('resource');
  if (resource !== config.resource && (resource !== null || grantType === 'authorization_code')) {
    return oauthError('invalid_target');
  }

  const now = new Date();
  const token = randomToken();
  const tokenData = {
    tokenHash: digest(token), tokenExpires: new Date(now.getTime() + accessTokenLifetime * 1000)
  };
  const binding = { clientId: config.clientId, resource: config.resource, redirectUri: config.redirectUri };

  if (grantType === 'refresh_token') {
    const currentRefreshToken = form.get('refresh_token') ?? '';
    if (!nonce.test(currentRefreshToken)) return oauthError('invalid_grant');
    const requestedScope = form.get('scope');
    if (requestedScope !== null && requestedScope !== scope && requestedScope !== renewableScope &&
        requestedScope !== offlineScope + ' ' + scope) return oauthError('invalid_scope');

    const nextRefreshToken = randomToken();
    const grant = await prisma.mcpGrant.updateMany({
      where: {
        ...binding, scope: renewableScope,
        refreshTokenHash: digest(currentRefreshToken), refreshTokenExpires: { gt: now }
      },
      data: { ...tokenData, refreshTokenHash: digest(nextRefreshToken) }
    });
    if (!grant.count) return oauthError('invalid_grant');
    return tokenResponse(token, requestedScope === scope ? scope : renewableScope, nextRefreshToken);
  }

  const code = form.get('code') ?? '';
  const verifier = form.get('code_verifier') ?? '';
  if (form.get('redirect_uri') !== config.redirectUri || !nonce.test(code) ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return oauthError('invalid_grant');
  const codeGrant = {
    ...binding, codeHash: digest(code), tokenHash: null, expiresAt: { gt: now },
    challenge: digest(verifier)
  };
  const refreshToken = randomToken();
  const renewableGrant = await prisma.mcpGrant.updateMany({
    where: { ...codeGrant, scope: renewableScope },
    data: {
      ...tokenData, refreshTokenHash: digest(refreshToken),
      refreshTokenExpires: new Date(now.getTime() + refreshTokenLifetime)
    }
  });
  if (renewableGrant.count) return tokenResponse(token, renewableScope, refreshToken);

  const grant = await prisma.mcpGrant.updateMany({
    where: { ...codeGrant, scope },
    data: tokenData
  });
  if (!grant.count) return oauthError('invalid_grant');
  return tokenResponse(token, scope);
}

export async function POST(request: Request, { params: { action } }: Context) {
  const config = mcpConfig();
  if (!config || !['authorize', 'connections', 'token'].includes(action)) return oauthError('not_found', 404);
  if (action !== 'token' && request.headers.get('origin') !== config.origin) return oauthError('access_denied', 403);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
    return oauthError('invalid_request');
  }
  const raw = await request.text();
  if (raw.length > 8192) return oauthError('invalid_request');
  const form = new URLSearchParams(raw);
  if ([...form.keys()].some((key) => form.getAll(key).length > 1)) return oauthError('invalid_request');
  if (action === 'token') return exchange(form, config);

  const payload = form.get('payload') ?? '';
  if (!equal(form.get('signature') ?? '', signForm(config.secret, payload))) return oauthError('access_denied', 403);
  const parsed = consentSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString()));
  const session = await auth();
  if (!parsed.success || !session?.user?.id) return oauthError('access_denied', 403);
  const consent = parsed.data;
  if (consent.action !== action || consent.userId !== session.user.id ||
      consent.expires < Date.now() || consent.resource !== config.resource ||
      consent.clientId !== config.clientId || consent.redirectUri !== config.redirectUri) {
    return oauthError('access_denied', 403);
  }

  const decision = form.get('decision');
  if (action === 'connections' && decision === 'revoke') {
    await prisma.mcpGrant.deleteMany({ where: { userId: consent.userId } });
    return new Response('MCP connections revoked.', { headers: privateHeaders });
  }
  if (action === 'connections') return oauthError('invalid_request');
  const membership = await activeMembership(consent.userId);
  if (decision !== 'approve' || membership?.tenantId !== consent.tenantId) {
    return callback(config, consent.state, { error: 'access_denied' });
  }
  const code = randomToken();
  await prisma.$transaction([
    prisma.mcpGrant.deleteMany({
      where: {
        userId: consent.userId,
        OR: [
          { tokenHash: null, expiresAt: { lte: new Date() } },
          {
            tokenExpires: { lte: new Date() },
            OR: [{ refreshTokenExpires: null }, { refreshTokenExpires: { lte: new Date() } }]
          }
        ]
      }
    }),
    prisma.mcpGrant.create({
      data: {
        codeHash: digest(code), expiresAt: new Date(Date.now() + 120_000),
        userId: consent.userId, tenantId: consent.tenantId, challenge: consent.challenge,
        clientId: config.clientId, resource: config.resource, redirectUri: config.redirectUri, scope: consent.offlineAccess ? renewableScope : scope
      }
    })
  ]);
  return callback(config, consent.state, { code });
}
