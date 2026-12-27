import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readBoundedRequestBody, RequestBodyTooLargeError } from '../supabase/functions/studioflow-payments/request-body.ts';
import { readBoundedResponseText, ResponseBodyTooLargeError } from '../supabase/functions/_shared/boundedResponse.ts';

function streamOf(chunks: Uint8Array[]) {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) controller.close();
      else controller.enqueue(chunks[index++]);
    },
  });
}

test('bounded request reader accepts a body at the exact byte limit', async () => {
  const body = new TextEncoder().encode('{"ok":true}');
  const result = await readBoundedRequestBody({ headers: new Headers(), body: streamOf([body]) }, body.byteLength);
  assert.deepEqual(result, body);
});

test('bounded request reader rejects an oversized chunked body', async () => {
  const body = new TextEncoder().encode('123456789');
  await assert.rejects(readBoundedRequestBody({ headers: new Headers(), body: streamOf([body]) }, 8), RequestBodyTooLargeError);
});

test('bounded request reader rejects an oversized declared length before reading', async () => {
  let pulled = false;
  const body = {
    getReader() {
      return {
        read: async () => { pulled = true; return { done: false, value: new Uint8Array([1]) }; },
        cancel: async () => undefined,
        releaseLock: () => undefined,
      };
    },
  } as unknown as ReadableStream<Uint8Array>;
  await assert.rejects(readBoundedRequestBody({ headers: new Headers({ 'content-length': '9' }), body }, 8), RequestBodyTooLargeError);
  assert.equal(pulled, false);
});

test('bounded provider response reader accepts exact limit and rejects chunked and declared overflow', async () => {
  const bytes = new TextEncoder().encode('{"ok":true}');
  assert.equal(await readBoundedResponseText(new Response(streamOf([bytes])), bytes.byteLength), '{"ok":true}');
  await assert.rejects(readBoundedResponseText(new Response(streamOf([new Uint8Array(9)])), 8), ResponseBodyTooLargeError);
  await assert.rejects(readBoundedResponseText({ headers: new Headers({ 'content-length': '9' }), body: null }, 8), ResponseBodyTooLargeError);
});
