import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBoundedFetch } from '../server/boundedFetch.ts';

function streamOf(chunks: Uint8Array[]) {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) controller.close();
      else controller.enqueue(chunks[index++]);
    },
  });
}

const mockFetch = (response: Response): typeof fetch => (async () => response) as typeof fetch;

test('bounded provider fetch preserves responses at the exact byte limit', async () => {
  const bytes = new TextEncoder().encode('{"ok":true}');
  const bounded = createBoundedFetch(bytes.byteLength, mockFetch(new Response(streamOf([bytes]), {
    status: 201,
    headers: { 'content-type': 'application/json', 'x-provider': 'test' },
  })));
  const response = await bounded('https://provider.invalid');
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('x-provider'), 'test');
  assert.equal(await response.text(), '{"ok":true}');
});

test('bounded provider fetch rejects oversized chunked responses before returning them', async () => {
  const bytes = new TextEncoder().encode('123456789');
  const bounded = createBoundedFetch(8, mockFetch(new Response(streamOf([bytes]))));
  await assert.rejects(bounded('https://provider.invalid'), /configured byte limit/);
});

test('bounded provider fetch rejects an oversized declared response length', async () => {
  const bounded = createBoundedFetch(8, mockFetch(new Response(null, { headers: { 'content-length': '9' } })));
  await assert.rejects(bounded('https://provider.invalid'), /configured byte limit/);
});
