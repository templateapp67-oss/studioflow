import { uploadWithProgress, type TransferProgress, type TransferProgressCallback } from "../lib/uploads/uploadWithProgress";

export type UploadTarget = { path: string; contentType: string };
export interface UploadAdapterInput<TFile extends Blob> {
  file: TFile;
  ownerId: string;
  signal?: AbortSignal;
  onProgress?: TransferProgressCallback;
}
export type UploadOperationInput<TFile extends Blob> =
  Omit<UploadAdapterInput<TFile>, "signal" | "onProgress"> & UploadTarget & {
    signal: AbortSignal;
    onProgress: TransferProgressCallback;
  };

export interface UploadAdapterDependencies<TFile extends Blob, TResult> {
  prepare(input: Pick<UploadAdapterInput<TFile>, "file" | "ownerId">): Promise<UploadTarget>;
  upload(input: UploadOperationInput<TFile>): Promise<TResult>;
  reconcile?(input: Pick<UploadAdapterInput<TFile>, "ownerId" | "file"> & UploadTarget): Promise<TResult | null>;
}

/**
 * Retries target the same deterministic owner-scoped object path. Supabase
 * Storage's current JS upload API has no AbortSignal; cancellation is therefore
 * represented as an uncertain result and reconciled by that exact path.
 */
export function createUploadAdapter<TFile extends Blob, TResult>(
  dependencies: UploadAdapterDependencies<TFile, TResult>,
) {
  const inFlight = new Map<string, Promise<TResult>>();
  return {
    async upload(input: UploadAdapterInput<TFile>): Promise<TResult> {
      const ownerId = String(input.ownerId ?? "").trim();
      if (!ownerId) throw new Error("Sign in before uploading files.");
      const target = await dependencies.prepare({ file: input.file, ownerId });
      if (!target.path || !target.contentType) throw new Error("The upload target could not be prepared.");
      const key = ownerId + ":" + target.path;
      const current = inFlight.get(key);
      if (current) return current;
      let pending: Promise<TResult>;
      pending = (async () => {
        try {
          return await uploadWithProgress(
            ({ signal, onProgress }) => dependencies.upload({ ...input, ownerId, ...target, signal, onProgress }),
            { signal: input.signal, onProgress: input.onProgress, totalBytes: input.file.size },
          );
        } catch (error) {
          if (dependencies.reconcile) {
            try {
              const recovered = await dependencies.reconcile({ ownerId, file: input.file, ...target });
              if (recovered !== null) return recovered;
            } catch { /* preserve the transport error; the next attempt reuses this path */ }
          }
          throw error;
        }
      })().finally(() => { if (inFlight.get(key) === pending) inFlight.delete(key); });
      inFlight.set(key, pending);
      return pending;
    },
  };
}

export type { TransferProgress, TransferProgressCallback };
