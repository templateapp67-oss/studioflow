import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import storefrontRenderer from '../dist/storefront-renderer.cjs';
import { configureStorefrontRenderer, configureWorkerPublicStorefrontLookup } from '../api/storefront';
import { startServer } from '../server';
import { KhushiLiveSession, durableLiveStore } from './khushiLiveSession';
export { KhushiLiveSession };
import { BookingVoiceSession, bookingVoiceApi, bookingVoiceProvider, isBookingVoicePage, allowBookingVoiceFrame } from './bookingVoiceSession.js';
import { bookingVoiceFrame } from './bookingVoiceFrame.js';
export { BookingVoiceSession };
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
const bookingBindings = env as typeof env & { BOOKING_VOICE_SESSIONS?: Parameters<typeof bookingVoiceApi>[1]; BOOKING_DOGRAH_EMBED_URL?: string };
const bookingNamespace = bookingBindings.BOOKING_VOICE_SESSIONS;
const bookingProvider = bookingVoiceProvider(bookingBindings.BOOKING_DOGRAH_EMBED_URL);

export default {
  fetch(request: Request): Promise<Response> {
    // The Node HTTP adapter uses an internal HTTP connection even when
    // the visitor connected over HTTPS. Forward the actual Worker URL
    // scheme, replacing any client-supplied value, so the Express canonical
    // middleware does not redirect HTTPS requests back to themselves.
    const url = new URL(request.url);
    // Never serve synthetic data to a non-loopback URL, even if a test binding
    // were accidentally configured on a deployed Worker.
    if (localAudit && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      return Promise.resolve(new Response('Local audit is loopback only', { status: 403 }));
    }
    // Dedicated customer booking voice surface; never routes through the existing assistants.
    const bookingFrame = bookingVoiceFrame(request, bookingNamespace ? bookingProvider : '');
    if (bookingFrame) return Promise.resolve(bookingFrame);
    if (url.pathname.startsWith('/api/booking-voice/')) return bookingVoiceApi(request, bookingNamespace, bookingProvider).then(result => result || new Response(null,{status:404}));
    const voiceFrame = homepageVoiceFrame(request, async () => {
      const asset = await env.ASSETS.fetch(new Request('https://www.nexorasalon.online/dograh-widget-loader.js'));
      if (!asset.ok) throw new Error('Public voice loader unavailable');
      return asset.text();
    });
    if (voiceFrame) return Promise.resolve(voiceFrame);
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-proto', url.protocol.slice(0, -1));
    const upstream = nodeHandler.fetch(new Request(request, { headers }));
    const response = bookingNamespace && bookingProvider && isBookingVoicePage(request) ? upstream.then(allowBookingVoiceFrame) : upstream;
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


