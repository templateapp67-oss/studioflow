// Test-only preload: a fake Supabase. Never contacts a provider.
const buckets = new Map();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  // api/storefront.ts still names the production project; answer it offline.
  if (url.hostname === 'zilwgiuiygqqardzutxi.supabase.co') {
    return json({ slug: 'demo-salon', content: { profile: { businessName: 'Fixture Salon', businessType: 'hair_salon', city: 'Jaipur' }, services: [], stylists: [], gallery: [], policies: {} }, published_at: '2026-01-01T00:00:00Z' });
  }
  if (url.hostname !== 'fixture.studioflow.invalid') throw new Error('Unexpected external fetch');
  if (url.pathname === '/rest/v1/rpc/studioflow_edge_rate_limit_claim') {
    const { p_bucket_key: key, p_max_attempts: max } = JSON.parse(init.body);
    const used = (buckets.get(key) || 0) + 1;
    buckets.set(key, used);
    return json({ allowed: used <= max, remaining: Math.max(0, max - used), retryAfterSeconds: 60 });
  }
  if (url.pathname === '/rest/v1/studioflow_websites') {
    if (url.searchParams.get('content->profile->>businessType') !== 'eq.tattoo_studio' || !url.searchParams.get('published_at')?.startsWith('lte.')) return json({}, 400);
    return json(url.searchParams.get('owner_id') === 'eq.11111111-1111-4111-8111-111111111111' ? [{ owner_id: '11111111-1111-4111-8111-111111111111' }] : []);
  }
  if (url.pathname.startsWith('/storage/v1/object/upload/sign/ink-references/')) {
    if (init.headers.apikey !== 'fixture-service-key') return json({}, 401);
    return json({ url: url.pathname.replace('/storage/v1', '') + '?token=fixture-token' });
  }
  return json(null);
};
