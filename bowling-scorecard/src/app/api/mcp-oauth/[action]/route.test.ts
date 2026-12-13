/** @jest-environment node */
import { auth } from '@/server/auth';
import { prisma } from '@/server/db/client';
import { digest } from '@/server/mcp/config';

import { GET, POST } from './route';

jest.mock('@/server/auth', () => ({ auth: jest.fn() }));
jest.mock('@/server/db/client', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    tenantMembership: { findUnique: jest.fn() },
    mcpGrant: { updateMany: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn()
  }
}));

const origin = 'https://bowling.example.com';
const callback = 'https://client.example.com/callback';
const verifier = 'v'.repeat(43);
const code = 'c'.repeat(43);
const updateMany = jest.mocked(prisma.mcpGrant.updateMany);

function exchange(overrides: Record<string, string> = {}) {
  return POST(new Request(origin + '/api/mcp-oauth/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', resource: origin + '/mcp',
      client_id: 'client', redirect_uri: callback, code, code_verifier: verifier,
      ...overrides
    })
  }), { params: { action: 'token' } });
}

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    MCP_ORIGIN: origin, MCP_CLIENT_ID: 'client',
    MCP_REDIRECT_URI: callback, NEXTAUTH_SECRET: 'test-secret'
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

it('rejects mismatched resource indicators and callbacks before looking up a code', async () => {
  expect(await (await exchange({ resource: origin })).json()).toEqual({ error: 'invalid_target' });
  expect(await (await exchange({ redirect_uri: callback + '/other' })).json()).toEqual({ error: 'invalid_grant' });
  expect(updateMany).not.toHaveBeenCalled();
});

it('offers renewable access when the client only requests read access', async () => {
  jest.mocked(auth).mockResolvedValue({ user: { id: 'user' } } as never);
  jest.mocked(prisma.user.findUnique).mockResolvedValue({ activeTenantId: 'tenant' } as never);
  jest.mocked(prisma.tenantMembership.findUnique).mockResolvedValue({
    tenantId: 'tenant', tenant: { name: 'Workspace' }
  } as never);
  const url = origin + '/api/mcp-oauth/authorize';
  const context = { params: { action: 'authorize' } };
  const query = new URLSearchParams({
    client_id: 'client', redirect_uri: callback, response_type: 'code',
    code_challenge_method: 'S256', code_challenge: digest(verifier),
    resource: origin + '/mcp', scope: 'bowling:read'
  });
  const page = await (await GET(new Request(`${url}?${query}`), context)).text();
  expect(page).toContain('Allow read access with renewal');
  expect(page).not.toContain('Allow for one hour');
  const response = await POST(new Request(url, {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams({
      decision: 'approve',
      payload: /name="payload" value="([^"]+)"/.exec(page)![1],
      signature: /name="signature" value="([^"]+)"/.exec(page)![1]
    })
  }), context);
  expect(response.status).toBe(303);
  expect(prisma.mcpGrant.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ scope: 'bowling:read offline_access', userId: 'user', tenantId: 'tenant' })
  });
});

it('exchanges only a live unused code matching its verifier and persists a token digest', async () => {
  updateMany.mockResolvedValue({ count: 0 }).mockResolvedValueOnce({ count: 0 })
    .mockResolvedValueOnce({ count: 1 });
  const response = await exchange();
  const token = await response.json();
  expect(response.status).toBe(200);
  expect(token).toMatchObject({ expires_in: 3600, scope: 'bowling:read', token_type: 'Bearer' });
  expect(token.refresh_token).toBeUndefined();
  expect(updateMany).toHaveBeenNthCalledWith(2, {
    where: {
      codeHash: digest(code), tokenHash: null, expiresAt: { gt: expect.any(Date) },
      clientId: 'client', redirectUri: callback, resource: origin + '/mcp',
      scope: 'bowling:read', challenge: digest(verifier)
    },
    data: { tokenHash: digest(token.access_token), tokenExpires: expect.any(Date) }
  });
  expect((await exchange()).status).toBe(400);
});

it('issues a hashed refresh token only for an offline grant and rotates it once', async () => {
  updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 })
    .mockResolvedValueOnce({ count: 0 });

  const token = await (await exchange()).json();
  expect(token.scope).toBe('bowling:read offline_access');
  expect(updateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
    where: expect.objectContaining({ scope: 'bowling:read offline_access' }),
    data: expect.objectContaining({
      refreshTokenHash: digest(token.refresh_token), refreshTokenExpires: expect.any(Date)
    })
  }));

  const request = { grant_type: 'refresh_token', refresh_token: token.refresh_token };
  const renewed = await (await exchange(request)).json();
  expect(renewed.access_token).not.toBe(token.access_token);
  expect(renewed.refresh_token).not.toBe(token.refresh_token);
  expect(updateMany).toHaveBeenNthCalledWith(2, {
    where: {
      clientId: 'client', resource: origin + '/mcp', redirectUri: callback,
      scope: 'bowling:read offline_access', refreshTokenHash: digest(token.refresh_token),
      refreshTokenExpires: { gt: expect.any(Date) }
    },
    data: {
      tokenHash: digest(renewed.access_token), tokenExpires: expect.any(Date),
      refreshTokenHash: digest(renewed.refresh_token)
    }
  });
  expect(await (await exchange(request)).json()).toEqual({ error: 'invalid_grant' });
});
