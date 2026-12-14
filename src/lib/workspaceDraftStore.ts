import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

/**
 * Device-local recovery copy of a user's owner workspace draft.
 *
 * Records are keyed by the Supabase user ID, validated again on read, and
 * contain only the app's existing draft/revision envelope. Server ownership
 * and conflict protection remain authoritative; IndexedDB is recovery storage,
 * not an authorization source or a second workspace database.
 */
export type WorkspaceRecoveryRecord = {
  userId: string;
  revision: number;
  draft: Record<string, unknown>;
  base?: Record<string, unknown>;
  updatedAt: number;
};

interface WorkspaceDraftDatabase extends DBSchema {
  drafts: {
    key: string;
    value: WorkspaceRecoveryRecord;
  };
}

const DATABASE_NAME = 'studioflow-workspace-recovery';
const DATABASE_VERSION = 1;
const STORE_NAME = 'drafts';

let databasePromise: Promise<IDBPDatabase<WorkspaceDraftDatabase>> | null = null;
let operationQueue: Promise<void> = Promise.resolve();

/** Serialize writes/clears so a delayed autosave cannot recreate a deleted draft. */
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = operationQueue.then(operation, operation);
  operationQueue = result.then(() => undefined, () => undefined);
  return result;
}

function database(): Promise<IDBPDatabase<WorkspaceDraftDatabase>> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  }
  if (!databasePromise) {
    databasePromise = openDB<WorkspaceDraftDatabase>(DATABASE_NAME, DATABASE_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    }).catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function validRecord(userId: string, value: unknown): value is WorkspaceRecoveryRecord {
  if (!isRecord(value)) return false;
  return value.userId === userId
    && Number.isSafeInteger(value.revision)
    && Number.isFinite(value.updatedAt)
    && isRecord(value.draft)
    && isRecord(value.draft.profile);
}

/** Save/update the caller's own device-local recovery record. */
export async function saveWorkspaceRecoveryDraft(
  userId: string,
  value: Omit<WorkspaceRecoveryRecord, 'userId' | 'updatedAt'> & { updatedAt?: number },
): Promise<void> {
  if (!userId || !Number.isSafeInteger(value.revision) || !isRecord(value.draft) || !isRecord(value.draft.profile)) {
    throw new Error('A valid user-scoped workspace draft is required.');
  }
  const record: WorkspaceRecoveryRecord = {
    userId,
    revision: value.revision,
    draft: value.draft,
    ...(isRecord(value.base) ? { base: value.base } : {}),
    updatedAt: Number.isFinite(value.updatedAt) ? Number(value.updatedAt) : Date.now(),
  };
  await serialize(async () => {
    const db = await database();
    await db.put(STORE_NAME, record, userId);
  });
}

/** Read only the requested user's latest device-local recovery record. */
export async function readWorkspaceRecoveryDraft(userId: string): Promise<WorkspaceRecoveryRecord | null> {
  if (!userId) return null;
  try {
    return await serialize(async () => {
      const db = await database();
      const value = await db.get(STORE_NAME, userId);
      return validRecord(userId, value) ? value : null;
    });
  } catch {
    return null;
  }
}

/** Clear only the requested user's record; other accounts are untouched. */
export async function clearWorkspaceRecoveryDraft(userId: string): Promise<void> {
  if (!userId) return;
  try {
    await serialize(async () => {
      const db = await database();
      await db.delete(STORE_NAME, userId);
    });
  } catch {
    // Browser privacy mode or quota errors must not turn logout into a crash.
  }
}
