/** @jest-environment node */
import { digest } from '@/server/mcp/config';
import { prisma } from '@/server/db/client';

import { POST } from './route';

jest.mock('@/server/db/client', () => ({
  prisma: {
    mcpGrant: { findFirst: jest.fn() },
    bowlingTeam: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    storedImage: { findFirst: jest.fn(), findMany: jest.fn() }
  }
}));

const endpoint = 'https://bowling.example.com/mcp';
const token = 'a'.repeat(43);
const findGrant = jest.mocked(prisma.mcpGrant.findFirst);
const findCard = jest.mocked(prisma.storedImage.findFirst);

function call(args: Record<string, unknown>, bearer?: string, tool = 'get_scorecard') {
  return POST(new Request(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(bearer ? { Authorization: 'Bearer ' + bearer } : {})
    },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: tool, arguments: args }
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

describe('list_team_players', () => {
  const findTeam = jest.mocked(prisma.bowlingTeam.findFirst);
  const findRoster = jest.mocked(prisma.$queryRaw);

  beforeEach(() => {
    findGrant.mockResolvedValue({ userId: 'user', tenantId: 'tenant', scope: 'bowling:read' } as never);
  });

  it('checks team ownership before reading the roster', async () => {
    findTeam.mockResolvedValue(null);
    const response = await call({ teamId: 'unavailable' }, token, 'list_team_players');
    expect((await response.json()).result).toMatchObject({ isError: true });
    expect(findTeam).toHaveBeenCalledWith({
      where: {
        id: 'unavailable', userId: 'user', tenantId: 'tenant',
        tenant: { memberships: { some: { userId: 'user' } } }
      },
      select: { id: true }
    });
    expect(findRoster).not.toHaveBeenCalled();
  });

  it('returns team-specific status and paginates an unfiltered roster', async () => {
    findTeam.mockResolvedValue({ id: 'team' } as never);
    findRoster.mockResolvedValue([
      { playerId: 'a', playerName: 'A', membershipStatus: 'active' },
      { playerId: 'b', playerName: 'B', membershipStatus: 'disabled' }
    ]);
    const first = await call({ teamId: 'team', limit: 1 }, token, 'list_team_players');
    expect((await first.json()).result.structuredContent).toEqual({
      items: [{ teamId: 'team', playerId: 'a', playerName: 'A', membershipStatus: 'active', isSubstitute: null }],
      nextCursor: 'a',
      membershipHistoryAvailable: false
    });

    findRoster.mockResolvedValue([{ playerId: 'b', playerName: 'B', membershipStatus: 'disabled' }]);
    const second = await call({
      teamId: 'team', after: 'a', membershipStatus: 'disabled', excludePlayerIds: ['sub']
    }, token, 'list_team_players');
    expect((await second.json()).result.structuredContent).toMatchObject({
      items: [{ teamId: 'team', playerId: 'b', membershipStatus: 'disabled' }],
      nextCursor: null
    });
    const [, ...params] = findRoster.mock.calls[1];
    expect(params).toEqual(expect.arrayContaining([
      expect.objectContaining({ sql: 'AND COALESCE(status."isDisabled", false) = ?', values: [true] }),
      expect.objectContaining({ sql: 'AND player.id NOT IN (?)', values: ['sub'] }),
      expect.objectContaining({ sql: 'AND player.id > ?', values: ['a'] })
    ]));
  });
});
