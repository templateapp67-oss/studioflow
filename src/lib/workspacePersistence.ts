import { openDB } from 'idb';

/**
 * Local recovery is a second, user-scoped copy of the already-RLS-protected
 * workspace draft. IndexedDB stores references/JSON only; uploaded image bytes
 * remain in Supabase Storage. This is best-effort device recovery, not an
 * authorization source and not a substitute for the revision-checked RPC.
 */

const DATABASE_NAME = 'studioflow-workspace-recovery';
const DATABASE_VERSION = 1;
const DRAFT_STORE = 'workspace-drafts';

export type WorkspaceRecoveryRecord = {
  ownerId: string;
  storageKey: string;
  revision: number;
  draft: unknown;
  base?: unknown;
  savedAt: number;
};

let databasePromise: ReturnType<typeof openDB> | null = null;

function openRecoveryDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable'));
  if (!databasePromise) {
    databasePromise = openDB(DATABASE_NAME, DATABASE_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(DRAFT_STORE)) {
          database.createObjectStore(DRAFT_STORE);
        }
      },
    }).catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

const recoveryKey = (ownerId: string, storageKey: string) => `${ownerId}:${storageKey}`;

export async function saveWorkspaceRecovery(
  ownerId: string,
  storageKey: string,
  value: Omit<WorkspaceRecoveryRecord, 'ownerId' | 'storageKey'>,
): Promise<boolean> {
  if (!ownerId || !storageKey || !value || typeof value.revision !== 'number' || !value.draft) return false;
  try {
    const database = await openRecoveryDatabase();
    const transaction = database.transaction(DRAFT_STORE, 'readwrite');
    await transaction.store.put({
      ...value,
      ownerId,
      storageKey,
      savedAt: Number.isFinite(value.savedAt) ? value.savedAt : Date.now(),
    } satisfies WorkspaceRecoveryRecord, recoveryKey(ownerId, storageKey));
    await transaction.done;
    return true;
  } catch {
    return false;
  }
}

export async function readWorkspaceRecovery(
  ownerId: string,
  storageKey: string,
): Promise<WorkspaceRecoveryRecord | null> {
  if (!ownerId || !storageKey) return null;
  try {
    const database = await openRecoveryDatabase();
    const value = await database.get(DRAFT_STORE, recoveryKey(ownerId, storageKey)) as WorkspaceRecoveryRecord | undefined;
    if (!value || value.ownerId !== ownerId || value.storageKey !== storageKey) return null;
    if (typeof value.revision !== 'number' || !value.draft || typeof value.savedAt !== 'number') return null;
    return value;
  } catch {
    return null;
  }
}

export async function clearWorkspaceRecovery(ownerId: string, storageKey: string): Promise<void> {
  if (!ownerId || !storageKey) return;
  try {
    const database = await openRecoveryDatabase();
    await database.delete(DRAFT_STORE, recoveryKey(ownerId, storageKey));
  } catch {
    // A blocked or unavailable IndexedDB must not interrupt explicit logout or
    // successful cloud saves; the synchronous localStorage copy is independent.
  }
}

export function readWorkspaceUiState<T extends Record<string, unknown>>(storageKey: string): T | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as T : null;
  } catch {
    return null;
  }
}

export function writeWorkspaceUiState(storageKey: string, state: Record<string, unknown>): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
