/** Older hosts without the signed endpoint can still use their existing storage policy.
 * A response from the signed endpoint itself (especially 429) must never fall back.
 */
export async function requestInkReferenceUpload(
  siteId: string,
  contentType: string,
  fetcher: typeof fetch = fetch,
): Promise<{ path: string; token: string } | null> {
  const response = await fetcher('/api/ink-reference-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId, contentType }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => { throw new Error('Reference uploads are temporarily unavailable. Please try again.'); });
  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  const body: unknown = isJson ? await response.json().catch(() => null) : null;
  const data = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  if (response.status === 429) throw new Error('Too many reference uploads. Please try again later.');
  if ((response.status === 404 || response.status === 405) &&
      (!isJson || data.error === 'Unknown API endpoint')) return null;
  if (!response.ok) throw new Error('Could not upload reference image. Please try again or continue without it.');
  const path = data.path;
  const token = data.token;
  if (typeof path !== 'string' || typeof token !== 'string' || !token ||
      !path.startsWith(siteId + '/') || !/^[a-f0-9-]{36}\.(?:jpg|png|webp)$/i.test(path.slice(siteId.length + 1))) {
    throw new Error('Could not verify the reference upload. Please try again.');
  }
  return { path, token };
}
