/**
 * Persistent browser storage for the Supabase Auth client.
 *
 * StudioFlow is a client-rendered SPA: its Supabase client performs authenticated
 * database, Storage and RPC requests directly from browser JavaScript. Supabase
 * therefore needs access to the refresh token in order to renew the session.
 * HttpOnly-only cookies are not compatible with this architecture: browser JS
 * cannot read or rotate a token held only by the server.
 *
 * The supported browser architecture is Supabase's persistent storage adapter.
 * localStorage survives tab/browser restarts; Supabase Auth remains responsible
 * for expiry, refresh-token rotation, reuse detection and server-side revocation.
 * This does NOT make a token immortal. Never store passwords or service-role keys.
 *
 * The previous build moved tokens into sessionStorage. We migrate those
 * tab-scoped values back to localStorage and remove the old copy only after a
 * successful durable write. Existing localStorage sessions are never deleted.
 */

export const AUTH_STORAGE_KEY = 'studioflow_supabase_session';

const LEGACY_AUTH_KEY_PATTERNS = [
  /^studioflow_supabase_session$/,
  /^sb-[a-z0-9]+-auth-token(\.\d+)?$/,
  /^sb-[a-z0-9]+-auth-token-code-verifier$/,
];

export function isLegacyAuthStorageKey(key: string): boolean {
  return LEGACY_AUTH_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

const memoryStore = new Map<string, string>();
type WebStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function webStorage(kind: 'sessionStorage' | 'localStorage'): WebStorage | null {
  try {
    const direct = (globalThis as Record<string, unknown>)[kind] as WebStorage | undefined;
    if (direct && typeof direct.getItem === 'function') return direct;
    const fromWindow = (globalThis as unknown as { window?: Record<string, unknown> }).window?.[kind] as WebStorage | undefined;
    if (fromWindow && typeof fromWindow.getItem === 'function') return fromWindow;
    return null;
  } catch {
    return null;
  }
}

const tryGet = (storage: WebStorage | null, key: string): string | null => {
  if (!storage) return null;
  try {
    const value = storage.getItem(key);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
};
const trySet = (storage: WebStorage | null, key: string, value: string): boolean => {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};
const tryRemove = (storage: WebStorage | null, key: string): void => {
  if (!storage) return;
  try { storage.removeItem(key); } catch { /* storage may be restricted */ }
};

/** Supabase Auth Storage adapter backed by durable localStorage. */
export function createPersistentAuthStorage() {
  return {
    getItem(key: string): string | null {
      const persistent = webStorage('localStorage');
      const fromPersistent = tryGet(persistent, key);
      if (fromPersistent !== null) {
        memoryStore.delete(key);
        return fromPersistent;
      }

      const fromMemory = memoryStore.get(key);
      if (fromMemory !== undefined) return fromMemory;

      const legacyTabStore = webStorage('sessionStorage');
      const fromLegacy = tryGet(legacyTabStore, key);
      if (fromLegacy !== null) {
        // Preserve the only copy if localStorage is unavailable or full.
        if (trySet(persistent, key, fromLegacy)) tryRemove(legacyTabStore, key);
        return fromLegacy;
      }
      return null;
    },

    setItem(key: string, value: string): void {
      const persistent = webStorage('localStorage');
      if (trySet(persistent, key, value)) {
        memoryStore.delete(key);
        tryRemove(webStorage('sessionStorage'), key);
        return;
      }

      // Restricted-storage fallback keeps the current tab working, but does not
      // claim that the session will survive closing the browser.
      if (trySet(webStorage('sessionStorage'), key, value)) {
        memoryStore.delete(key);
      } else {
        memoryStore.set(key, value);
      }
    },

    removeItem(key: string): void {
      memoryStore.delete(key);
      tryRemove(webStorage('localStorage'), key);
      tryRemove(webStorage('sessionStorage'), key);
    },
  };
}

/** @deprecated Import-compatible alias; this adapter is now persistent. */
export const createSessionAuthStorage = createPersistentAuthStorage;

/**
 * Migrate known legacy tab-scoped auth keys to durable localStorage.
 * The source is removed only after the durable write succeeds. Existing
 * localStorage sessions are deliberately never swept or deleted.
 */
export function removeLegacyAuthTokens(currentKey: string = AUTH_STORAGE_KEY): number {
  const persistent = webStorage('localStorage');
  const legacyTabStore = webStorage('sessionStorage');
  if (!legacyTabStore) return 0;
  let migrated = 0;

  const migrate = (key: string) => {
    if (!isLegacyAuthStorageKey(key) && key !== currentKey) return;
    const value = tryGet(legacyTabStore, key);
    if (value === null) return;
    const durableValue = tryGet(persistent, key);
    if (durableValue !== null) {
      // A durable session wins if an older tab still has a stale copy.
      tryRemove(legacyTabStore, key);
      return;
    }
    if (trySet(persistent, key, value)) {
      tryRemove(legacyTabStore, key);
      migrated += 1;
    }
  };

  try {
    const length = (legacyTabStore as Partial<Storage>).length;
    const count = typeof length === 'number' ? length : NaN;
    if (Number.isFinite(count) && typeof (legacyTabStore as Partial<Storage>).key === 'function') {
      const keys: string[] = [];
      for (let index = 0; index < count; index += 1) {
        try {
          const key = (legacyTabStore as Partial<Storage>).key!(index);
          if (key && (isLegacyAuthStorageKey(key) || key === currentKey)) keys.push(key);
        } catch { /* restricted key enumeration */ }
      }
      keys.forEach(migrate);
      return migrated;
    }
  } catch { /* fall through to the configured key */ }

  migrate(currentKey);
  return migrated;
}

/** A quick presence hint only; Supabase Auth validates and restores the session. */
export function hasPersistedAuthSession(storageKey: string = AUTH_STORAGE_KEY): boolean {
  try {
    return createPersistentAuthStorage().getItem(storageKey) !== null;
  } catch {
    return false;
  }
}
