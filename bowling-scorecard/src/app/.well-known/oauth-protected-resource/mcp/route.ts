import { mcpConfig, offlineScope, scope } from '@/server/mcp/config';

export const dynamic = 'force-dynamic';

export function GET() {
  const config = mcpConfig();
  if (!config) return new Response(null, { status: 404 });
  return Response.json({
    resource: config.resource,
    authorization_servers: [config.origin],
    scopes_supported: [scope, offlineScope],
    bearer_methods_supported: ['header']
  });
}
