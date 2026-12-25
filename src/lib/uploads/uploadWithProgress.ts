export type TransferPhase = "starting" | "uploading" | "downloading" | "complete" | "error";
export type TransferProgress = { phase: TransferPhase; loaded?: number; total?: number; percent?: number };
export type TransferProgressCallback = (progress: TransferProgress) => void;

export class UploadOutcomeUnknownError extends Error {
  readonly outcomeUnknown = true;
  constructor(message = "The upload was interrupted. Its storage status must be checked before retrying.") {
    super(message);
    this.name = "UploadOutcomeUnknownError";
  }
}

/** Reports only transport-supplied byte counts; timeouts/cancellation do not claim remote rollback. */
export async function uploadWithProgress<TResult>(
  operation: (context: { signal: AbortSignal; onProgress: TransferProgressCallback }) => Promise<TResult>,
  options: { signal?: AbortSignal; onProgress?: TransferProgressCallback; totalBytes?: number; timeoutMs?: number } = {},
): Promise<TResult> {
  if (options.signal?.aborted) throw new UploadOutcomeUnknownError("Upload cancelled before it started.");
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  options.signal?.addEventListener("abort", forwardAbort, { once: true });
  const report: TransferProgressCallback = (progress) => {
    const loaded = typeof progress.loaded === "number" && Number.isFinite(progress.loaded) ? Math.max(0, progress.loaded) : undefined;
    const total = typeof progress.total === "number" && Number.isFinite(progress.total) && progress.total > 0 ? progress.total : undefined;
    options.onProgress?.({
      ...progress,
      ...(loaded !== undefined ? { loaded } : {}),
      ...(total !== undefined ? { total } : {}),
      ...(loaded !== undefined && total !== undefined ? { percent: Math.max(0, Math.min(100, loaded / total * 100)) } : {}),
    });
  };
  report({ phase: "starting" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const remote = Promise.resolve().then(() => operation({ signal: controller.signal, onProgress: report }));
  try {
    const deadline = new Promise<never>((_, reject) => {
      const timeoutMs = options.timeoutMs ?? 60_000;
      if (timeoutMs > 0) timer = setTimeout(() => {
        controller.abort();
        reject(new UploadOutcomeUnknownError("The upload timed out. Check storage status before retrying."));
      }, timeoutMs);
    });
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(
        new UploadOutcomeUnknownError("The upload was cancelled or interrupted. Check storage status before retrying."),
      ), { once: true });
    });
    const result = await Promise.race([remote, deadline, aborted]);
    if (options.signal?.aborted) throw new UploadOutcomeUnknownError("The upload was cancelled after it started. Its remote outcome is being reconciled.");
    const total = options.totalBytes && options.totalBytes > 0 ? options.totalBytes : undefined;
    report({ phase: "complete", ...(total !== undefined ? { loaded: total, total } : {}) });
    return result;
  } catch (error) {
    report({ phase: "error" });
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener("abort", forwardAbort);
    void remote.catch(() => undefined);
  }
}
