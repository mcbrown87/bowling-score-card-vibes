/** @jest-environment node */
import { digest } from '@/server/mcp/config';
import { prisma } from '@/server/db/client';

import { POST } from './route';

jest.mock('@/server/db/client', () => ({
  prisma: {
    mcpGrant: { findFirst: jest.fn() },
    storedImage: { findFirst: jest.fn(), findMany: jest.fn() }
  }
}));

const endpoint = 'https://bowling.example.com/mcp';
const token = 'a'.repeat(43);
const findGrant = jest.mocked(prisma.mcpGrant.findFirst);
const findCard = jest.mocked(prisma.storedImage.findFirst);

function call(args: { id: string }, bearer?: string) {
  return POST(new Request(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(bearer ? { Authorization: 'Bearer ' + bearer } : {})
    },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'get_scorecard', arguments: args }
    })
  }));
}

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    MCP_ORIGIN: new URL(endpoint).origin,
    MCP_CLIENT_ID: 'test-client',
    MCP_REDIRECT_URI: 'https://client.example.com/callback',
    NEXTAUTH_SECRET: 'test-secret'
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

it('challenges unauthenticated clients without reading data', async () => {
  const response = await call({ id: 'card' });
  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toBe(
    `Bearer resource_metadata="${new URL(endpoint).origin}/.well-known/oauth-protected-resource/mcp", scope="bowling:read offline_access"`
  );
  expect(findGrant).not.toHaveBeenCalled();
  expect(findCard).not.toHaveBeenCalled();
});

it('checks the token audience and expiration and rejects an invalid scope', async () => {
  findGrant.mockResolvedValueOnce(null);
  expect((await call({ id: 'card' }, token)).status).toBe(401);
  expect(findGrant).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({
      tokenHash: digest(token), resource: endpoint, tokenExpires: { gt: expect.any(Date) }
    })
  }));
  findGrant.mockResolvedValueOnce({ userId: 'user', tenantId: 'tenant', scope: 'other' } as never);
  expect((await call({ id: 'card' }, token)).status).toBe(403);
  expect(findCard).not.toHaveBeenCalled();
});

it('scopes a detail query to the grant owner and workspace, with live membership', async () => {
  findGrant.mockResolvedValueOnce({ userId: 'user', tenantId: 'tenant', scope: 'bowling:read' } as never);
  findCard.mockResolvedValueOnce(null);
  const response = await call({ id: 'another-users-card' }, token);
  expect((await response.json()).result).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: 'Scorecard not found.' }]
  });
  expect(findCard).toHaveBeenCalledWith(expect.objectContaining({
    where: {
      id: 'another-users-card', userId: 'user', tenantId: 'tenant',
      tenant: { memberships: { some: { userId: 'user' } } }
    }
  }));
});
