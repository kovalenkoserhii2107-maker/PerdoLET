import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { handleApi } from './api';
import { handleAuthorize } from './consent';
import type { Env } from './db';
import { handleLink } from './link';
import { handleMcp, type McpProps } from './mcp';
import { handleRelease } from './release';
import { handleWeb } from './web';

const site = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url), path = url.pathname;
    if (path === '/app' || path.startsWith('/app/')) return handleWeb(req, env, url);
    if (path.startsWith('/a/')) return handleLink(req, env, path);
    if (path === '/authorize') return handleAuthorize(req, env);
    if (path === '/v1/app' || path === '/download' || path.startsWith('/download/')) return handleRelease(req, env, path);
    if (path.startsWith('/v1/')) return handleApi(req, env, path);
    if (path === '/') return new Response('PerdoLET', { headers: { 'Content-Type': 'text/plain' } });
    return new Response('Not found', { status: 404 });
  },
};

const mcp = {
  fetch: (req: Request, env: Env, ctx: ExecutionContext & { props?: unknown }) => handleMcp(req, env, ctx.props as McpProps),
};

let provider: OAuthProvider<Env> | undefined;

function getProvider(origin: string): OAuthProvider<Env> {
  return (provider ??= new OAuthProvider<Env>({
    apiRoute: '/mcp',
    apiHandler: mcp,
    defaultHandler: site,
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/oauth/register',
    clientIdMetadataDocumentEnabled: true,
    scopesSupported: ['garage', 'offline_access'],
    requiredScopes: ['garage'],
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
    refreshTokenTTL: 365 * 86_400,
  }));
}

export default {
  async fetch(req, env, ctx) {
    try {
      return await getProvider(env.PUBLIC_ORIGIN).fetch(req, env, ctx);
    } catch (e) {
      console.error(e instanceof Error ? e.stack : e);
      return Response.json({ error: 'internal' }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
