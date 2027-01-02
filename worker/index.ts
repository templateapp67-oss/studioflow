import { httpServerHandler } from 'cloudflare:node';
import { isIP } from 'node:net';
import { env } from 'cloudflare:workers';
import storefrontRenderer from '../dist/storefront-renderer.cjs';
import { configureStorefrontRenderer, configureWorkerPublicStorefrontLookup } from '../api/storefront';
import { startServer } from '../server';
import { KhushiLiveSession, durableLiveStore } from './khushiLiveSession';
export { KhushiLiveSession };
import { homepageVoiceFrame } from './homepageVoiceFrame.js';

const port = 8787;
// Read the explicit Worker binding, not the bridged Node process environment.
// This is only supplied by the loopback CI launcher, never production config.
const localAudit = String((env as typeof env & { STUDIOFLOW_LOCAL_AUDIT?: string | number }).STUDIOFLOW_LOCAL_AUDIT ?? '') === '1';

// Initialize the minified production renderer once in the startup context,
// which has a separate budget from Free Plan requests. Never move this
// initialization into a request or cache a request-owned import promise.
configureStorefrontRenderer(
  ((storefrontRenderer as { default?: unknown }).default ?? storefrontRenderer) as never,
);
configureWorkerPublicStorefrontLookup(fetch, localAudit);

const khushiNamespace = (env as typeof env & { KHUSHI_LIVE_SESSIONS?: Parameters<typeof durableLiveStore>[0] }).KHUSHI_LIVE_SESSIONS;
await startServer({ port, assets: env.ASSETS, khushiLiveStore: khushiNamespace ? durableLiveStore(khushiNamespace) : undefined });
const nodeHandler = httpServerHandler({ port });

export default {
  async fetch(request: Request, _env?: unknown, ctx?: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    // The Node HTTP adapter uses an internal HTTP connection even when
    // the visitor connected over HTTPS. Forward the actual Worker URL
    // scheme, replacing any client-supplied value, so the Express canonical
    // middleware does not redirect HTTPS requests back to themselves.
    const url = new URL(request.url);
    // Never serve synthetic data to a non-loopback URL, even if a test binding
    // were accidentally configured on a deployed Worker.
    if (localAudit && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      return new Response('Local audit is loopback only', { status: 403 });
    }
    const voiceFrame = homepageVoiceFrame(request, async () => {
      const asset = await env.ASSETS.fetch(new Request('https://www.nexorasalon.online/dograh-widget-loader.js'));
      if (!asset.ok) throw new Error('Public voice loader unavailable');
      return asset.text();
    });
    if (voiceFrame) return Promise.resolve(voiceFrame);
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-proto', url.protocol.slice(0, -1));
    // Cloudflare does not set this header, so a visitor-supplied value is dropped.
    headers.delete('x-forwarded-host');
    // Rate limits key on the visitor, so forward only Cloudflare's verified address.
    const visitor = request.headers.get('cf-connecting-ip');
    headers.delete('x-forwarded-for');
    if (visitor && isIP(visitor)) headers.set('x-forwarded-for', visitor);
    const edgeCache = (globalThis as { caches?: { default?: { match(r: Request): Promise<Response | undefined>; put(r: Request, s: Response): Promise<void> } } }).caches?.default;
    const cacheable = !localAudit && Boolean(edgeCache && ctx) && request.method === 'GET' && url.pathname === '/'
      && [...url.searchParams.keys()].join() === 'site'
      && !['authorization', 'cookie', 'range'].some(name => request.headers.has(name));
    if (cacheable) {
      // Cache availability must never determine whether a storefront works.
      try {
        const hit = await edgeCache!.match(request);
        if (hit) return hit;
      } catch { /* Fall through to the origin. */ }
    }
    const response = nodeHandler.fetch(new Request(request, { headers }));
    if (cacheable) {
      const fresh = await response;
      const control = fresh.headers.get('cache-control') ?? '';
      const directives = control.toLowerCase().split(',').map(value => value.trim());
      const positiveSharedAge = directives.some(value => /^s-maxage=[1-9]\d*$/.test(value));
      const unsafeDirectives = directives.some(value => /^(private|no-store|no-cache)(?:=|$)/.test(value));
      const vary = (fresh.headers.get('vary') ?? '').toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
      if (fresh.status === 200 && directives.includes('public') && positiveSharedAge && !unsafeDirectives
          && !fresh.headers.has('set-cookie') && vary.every(value => value === 'host')) {
        ctx!.waitUntil(edgeCache!.put(request, fresh.clone()).catch(() => undefined));
      }
      return fresh;
    }
    if (!localAudit || url.pathname !== '/api/health') return response;
    // CI must establish that the isolated mode actually started before it
    // sends any storefront request (otherwise that request could hit live DB).
    return response.then(result => {
      const headers = new Headers(result.headers);
      headers.set('X-NEXORA-Worker-Audit', 'local');
      return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
    });
  },
};

