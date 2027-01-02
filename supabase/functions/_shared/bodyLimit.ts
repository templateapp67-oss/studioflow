/** Reads a request body, stopping as soon as it exceeds maxBytes. Returns null when too large. */
export async function readTextLimited(req: Request, maxBytes: number): Promise<string | null> {
  if (Number(req.headers.get('content-length') || 0) > maxBytes) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}
