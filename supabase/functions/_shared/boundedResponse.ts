/** An upstream provider response exceeded the bounded parsing budget. */
export class ResponseBodyTooLargeError extends Error {
  constructor() {
    super('Provider response body is too large.');
    this.name = 'ResponseBodyTooLargeError';
  }
}

/** Read a provider response incrementally before decoding or parsing. */
export async function readBoundedResponseText(
  response: Pick<Response, 'headers' | 'body'>,
  maxBytes: number,
): Promise<string> {
  const max = Math.max(0, Math.floor(maxBytes));
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null && /^\d+$/.test(declaredLength.trim())) {
    if (Number(declaredLength) > max) throw new ResponseBodyTooLargeError();
  }
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) continue;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        throw new ResponseBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* already cancelled/closed */ }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
