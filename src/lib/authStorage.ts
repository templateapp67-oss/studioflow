/**
 * Persistent Supabase browser-session storage.
 *
 * StudioFlow is currently a browser SPA using the supported Supabase JS
 * persistSession/autoRefreshToken flow. HttpOnly cookie sessions require a
 * server-managed SSR/API auth architecture that this application does not
 * currently use; this adapter therefore persists only the Supabase session
 * envelope (access/refresh tokens) in origin-scoped Web Storage.
 *
 * localStorage survives tab closure, browser restarts and device restarts.
 * Supabase remains responsible for refresh-token rotation, access-token expiry,
 * and server-side revocation. This does NOT make a token permanent. XSS remains
 * a threat to any JS-readable browser storage, so keep the existing CSP,
 * output-encoding and dependency controls in place. Passwords and privileged
 * credentials are never stored here.
 *
 * Migration:
 * - Prior StudioFlow builds stored this key in sessionStorage. On first read,
 *   or at module initialization, move that tab's valid session to localStorage.
 * - Existing localStorage sessions from older builds remain usable.
 * - OAuth code-verifier and other transient flow keys are not migrated.
 */

export const AUTH_STORAGE_KEY = 'studioflow_supabase_session';

/** Supabase token keys that may be migrated from an earlier StudioFlow build. */
const LEGACY_AUTH_KEY_PATTERNS = [
  /^studioflow_supabase_session$/,
  /^sb-[a-z0-9]+-auth-token(\.\d+)?$/,
];

export function isLegacyAuthStorageKey(key: string): boolean {
  return LEGACY_AUTH_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

/** In-memory fallback for environments where Web Storage is unavailable. */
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

/**
 * Drop-in Supabase Auth storage adapter. localStorage is the durable primary
 * store; a tab-scoped or in-memory fallback is used only when persistence is
 * blocked by the browser.
 */
export function createPersistentAuthStorage() {
  return {
    getItem(key: string): string | null {
      const persistent = webStorage('localStorage');
      const fromPersistent = tryGet(persistent, key);
      if (fromPersistent !== null) return fromPersistent;

      // Seamless one-way migration from the previous tab-only implementation.
      const session = webStorage('sessionStorage');
      const fromSession = tryGet(session, key);
      if (fromSession !== null) {
        if (trySet(persistent, key, fromSession)) tryRemove(session, key);
        return fromSession;
      }

      return memoryStore.get(key) ?? null;
    },

    setItem(key: string, value: string): void {
      if (trySet(webStorage('localStorage'), key, value)) {
        memoryStore.delete(key);
      } else if (trySet(webStorage('sessionStorage'), key, value)) {
        // Preserve the active tab's session when durable storage is blocked.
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

/** @deprecated Use createPersistentAuthStorage. Kept for existing importers. */
export const createSessionAuthStorage = createPersistentAuthStorage;

/**
 * Migrate the previous tab-scoped session to durable storage before the app
 * router checks for an existing sign-in. Never remove the only available copy:
 * the sessionStorage value is deleted only after localStorage accepts it.
 */
export function migrateSessionAuthTokens(currentKey: string = AUTH_STORAGE_KEY): number {
  const session = webStorage('sessionStorage');
  const persistent = webStorage('localStorage');
  if (!session || !persistent) return 0;

  let migrated = 0;
  const move = (key: string) => {
    if (!isLegacyAuthStorageKey(key)) return;
    const value = tryGet(session, key);
    if (value === null) return;
    const existing = tryGet(persistent, key);
    if (existing === null) {
      if (!trySet(persistent, key, value)) return;
      migrated += 1;
    }
    // A durable existing session wins; do not leave a second stale copy.
    tryRemove(session, key);
  };

  try {
    const count = (session as Partial<Storage>).length;
    if (typeof count === 'number' && Number.isFinite(count) && typeof (session as Partial<Storage>).key === 'function') {
      const keys: string[] = [];
      for (let index = 0; index < count; index += 1) {
        try {
          const key = (session as Partial<Storage>).key!(index);
          if (key && isLegacyAuthStorageKey(key)) keys.push(key);
        } catch { /* continue with other keys */ }
      }
      for (const key of keys) move(key);
      return migrated;
    }
  } catch { /* fall through to the known key */ }

  move(currentKey);
  return migrated;
}

/** @deprecated Use migrateSessionAuthTokens. Kept for existing importers. */
export const removeLegacyAuthTokens = migrateSessionAuthTokens;

/** True when a valid-looking persisted Supabase session envelope is present. */
export function hasPersistedAuthSession(storageKey: string = AUTH_STORAGE_KEY): boolean {
  try {
    return createPersistentAuthStorage().getItem(storageKey) !== null;
  } catch {
    return false;
  }
}
