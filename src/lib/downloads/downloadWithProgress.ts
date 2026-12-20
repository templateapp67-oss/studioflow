import type { TransferProgressCallback } from "../uploads/uploadWithProgress";

export async function downloadWithProgress(
  source: Blob | Response | string,
  fileName: string,
  options: { signal?: AbortSignal; onProgress?: TransferProgressCallback } = {},
): Promise<{ fileName: string; byteLength: number }> {
  if (options.signal?.aborted) throw new Error("Download cancelled.");
  let blob: Blob;
  if (typeof source === "string") {
    const response = await fetch(source, { signal: options.signal });
    if (!response.ok) throw new Error(`Download failed with status ${response.status}.`);
    blob = await readResponse(response, options.onProgress);
  } else if (typeof Response !== "undefined" && source instanceof Response) {
    if (!source.ok) throw new Error(`Download failed with status ${source.status}.`);
    blob = await readResponse(source, options.onProgress);
  } else {
    blob = source as Blob;
    options.onProgress?.({ phase: "complete", loaded: blob.size, total: blob.size, percent: 100 });
  }
  if (options.signal?.aborted) throw new Error("Download cancelled.");
  if (typeof document === "undefined" || typeof URL === "undefined") throw new Error("Downloads are available in a browser.");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { fileName, byteLength: blob.size };
}

async function readResponse(response: Response, onProgress?: TransferProgressCallback): Promise<Blob> {
  const totalHeader = Number(response.headers.get("content-length"));
  const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : undefined;
  if (!response.body) {
    const blob = await response.blob();
    onProgress?.({ phase: "complete", loaded: blob.size, total: total ?? blob.size, percent: 100 });
    return blob;
  }
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let loaded = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const chunk = new ArrayBuffer(value.byteLength);
        new Uint8Array(chunk).set(value);
        chunks.push(chunk);
        loaded += value.byteLength;
        onProgress?.({
          phase: "downloading", loaded,
          ...(total !== undefined ? { total, percent: Math.min(100, loaded / total * 100) } : {}),
        });
      }
    }
  } finally {
    reader.releaseLock();
  }
  const blob = new Blob(chunks, { type: response.headers.get("content-type") || "application/octet-stream" });
  onProgress?.({ phase: "complete", loaded: blob.size, total: total ?? blob.size, percent: 100 });
  return blob;
}
