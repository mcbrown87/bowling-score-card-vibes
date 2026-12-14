import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';

import { prisma } from '@/server/db/client';
import { digest, mcpConfig, privateHeaders, renewableScope, scope } from '@/server/mcp/config';
import { bowlingServer } from '@/server/mcp/tools';

export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  const config = mcpConfig();
  if (!config) return new Response(null, { status: 404 });
  const origin = request.headers.get('origin');
  if (origin && origin !== config.origin) return new Response(null, { status: 403 });
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const grant = token ? await prisma.mcpGrant.findFirst({
    where: {
      tokenHash: digest(token), tokenExpires: { gt: new Date() },
      resource: config.resource, clientId: config.clientId, redirectUri: config.redirectUri
    },
    select: { userId: true, tenantId: true, scope: true }
  }) : null;
  if (!grant || (grant.scope !== scope && grant.scope !== renewableScope)) {
    const requestedScope = grant ? scope : renewableScope;
    const challenge = `Bearer resource_metadata="${config.metadata}", scope="${requestedScope}"`;
    const error = grant ? 'insufficient_scope' : token ? 'invalid_token' : null;
    return new Response(null, {
      status: grant ? 403 : 401,
      headers: { ...privateHeaders, 'WWW-Authenticate': error ? `${challenge}, error="${error}"` : challenge }
    });
  }
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { ...privateHeaders, Allow: 'POST' } });
  }
  const server = bowlingServer(grant.userId, grant.tenantId, config.origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: response.status, headers });
  } finally {
    await server.close();
  }
}

export { handle as GET, handle as POST, handle as DELETE };
