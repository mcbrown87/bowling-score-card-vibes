import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const scope = 'bowling:read';
export const offlineScope = 'offline_access';
export const renewableScope = scope + ' ' + offlineScope;
export const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
export const randomToken = () => randomBytes(32).toString('base64url');

function allowsHttp(url: URL) {
  return process.env.NODE_ENV === 'development' && url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

export function mcpConfig() {
  const { MCP_ORIGIN, MCP_CLIENT_ID, MCP_REDIRECT_URI, NEXTAUTH_SECRET } = process.env;
  if (!MCP_ORIGIN || !MCP_CLIENT_ID || !MCP_REDIRECT_URI || !NEXTAUTH_SECRET) return null;
  const origin = URL.canParse(MCP_ORIGIN) ? new URL(MCP_ORIGIN) : null;
  const redirect = URL.canParse(MCP_REDIRECT_URI) ? new URL(MCP_REDIRECT_URI) : null;
  if (!origin || origin.origin !== MCP_ORIGIN || !redirect || redirect.hash ||
      redirect.username || redirect.password ||
      (origin.protocol !== 'https:' && !allowsHttp(origin)) ||
      (redirect.protocol !== 'https:' && !(allowsHttp(origin) && allowsHttp(redirect)))) return null;

  return {
    origin: origin.origin,
    resource: origin.origin + '/mcp',
    metadata: origin.origin + '/.well-known/oauth-protected-resource/mcp',
    clientId: MCP_CLIENT_ID,
    redirectUri: MCP_REDIRECT_URI,
    secret: NEXTAUTH_SECRET
  };
}

export function signForm(secret: string, value: string) {
  return createHmac('sha256', secret).update('bowling-mcp-form:').update(value).digest('base64url');
}

export function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export const privateHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
