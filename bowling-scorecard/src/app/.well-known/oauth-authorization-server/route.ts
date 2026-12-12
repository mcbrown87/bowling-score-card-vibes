import { mcpConfig, offlineScope, scope } from '@/server/mcp/config';

export const dynamic = 'force-dynamic';

export function GET() {
  const config = mcpConfig();
  if (!config) return new Response(null, { status: 404 });
  return Response.json({
    issuer: config.origin,
    authorization_endpoint: config.origin + '/api/mcp-oauth/authorize',
    token_endpoint: config.origin + '/api/mcp-oauth/token',
    authorization_response_iss_parameter_supported: true,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [scope, offlineScope]
  });
}
