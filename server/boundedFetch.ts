/** Stream and cap external provider responses before an SDK buffers/parses them. */
export function createBoundedFetch(
  maxBytes: number,
  fetchImpl: typeof fetch = fetch,
): typeof fetch {
  const limit = Math.max(0, Math.floor(maxBytes));
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await fetchImpl(input, init);
    const declaredLength = response.headers.get('content-length');
    if (declaredLength !== null && /^\d+$/.test(declaredLength.trim()) && Number(declaredLength) > limit) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Provider response exceeded the configured byte limit.');
    }
    const reader = response.body?.getReader();
    if (!reader) return response;
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!(value instanceof Uint8Array)) continue;
        total += value.byteLength;
        if (total > limit) {
          await reader.cancel().catch(() => undefined);
          throw new Error('Provider response exceeded the configured byte limit.');
        }
        chunks.push(value);
      }
    } finally {
      try { reader.releaseLock(); } catch { /* already cancelled/closed */ }
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}
