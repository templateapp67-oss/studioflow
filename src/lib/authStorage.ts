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
 * Persistent Supabase browser-session storage.
 *
 * StudioFlow is a browser SPA using the supported Supabase JS
 * persistSession/autoRefreshToken flow. HttpOnly cookie sessions require a
 * server-managed SSR/API auth architecture that this application does not
 * currently use; the current browser client therefore persists Supabase's
 * refreshable session envelope in origin-scoped Web Storage.
 *
 * localStorage survives tab closure and browser restarts. Supabase remains
 * responsible for refresh-token rotation, access-token expiry and revocation.
 * This is not a permanent token. JavaScript-readable storage remains exposed
 * to successful same-origin XSS, so retain the app's strict script CSP,
 * output encoding and dependency controls. Passwords and privileged keys are
 * never stored here.
 *
 * Legacy migration:
 * - The prior app-specific sessionStorage key is promoted to localStorage.
 * - Older Supabase sb-<ref>-auth-token localStorage keys are moved to the
 *   current StudioFlow key when no active-tab session takes precedence.
 * - Legacy PKCE code-verifier values are kept in sessionStorage, not promoted
 *   to durable session storage.
 */

export const AUTH_STORAGE_KEY = 'studioflow_supabase_session';

const LEGACY_AUTH_KEY_PATTERNS = [
const LEGACY_SESSION_KEY_PATTERNS = [
  /^studioflow_supabase_session$/,
  /^sb-[a-z0-9]+-auth-token(\.\d+)?$/,
];
const LEGACY_VERIFIER_KEY_PATTERNS = [
  /^sb-[a-z0-9]+-auth-token-code-verifier$/,
  /^studioflow_supabase_session-code-verifier$/,
];

function isLegacySessionTokenKey(key: string): boolean {
  return LEGACY_SESSION_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isOAuthVerifierKey(key: string): boolean {
  return LEGACY_VERIFIER_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

export function isLegacyAuthStorageKey(key: string): boolean {
  return isLegacySessionTokenKey(key) || isOAuthVerifierKey(key);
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

/** Supabase Auth Storage adapter backed by durable localStorage. */
function storageKeys(storage: WebStorage | null): string[] {
  if (!storage) return [];
  try {
    const candidate = storage as Partial<Storage>;
    if (typeof candidate.length !== 'number' || !Number.isFinite(candidate.length) || typeof candidate.key !== 'function') return [];
    const keys: string[] = [];
    for (let index = 0; index < candidate.length; index += 1) {
      try {
        const key = candidate.key(index);
        if (key) keys.push(key);
      } catch { /* continue with the remaining keys */ }
    }
    return keys;
  } catch {
    return [];
  }
}

/**
 * Supabase Auth storage adapter. Durable sessions use localStorage; transient
 * PKCE verifier values stay in sessionStorage when the browser permits it.
 */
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
      const session = webStorage('sessionStorage');

      if (isOAuthVerifierKey(key)) {
        const fromSession = tryGet(session, key);
        if (fromSession !== null) return fromSession;
        const fromPersistent = tryGet(persistent, key);
        if (fromPersistent !== null) {
          if (trySet(session, key, fromPersistent)) tryRemove(persistent, key);
          return fromPersistent;
        }
      } else {
        const fromPersistent = tryGet(persistent, key);
        if (fromPersistent !== null) return fromPersistent;
        const fromSession = tryGet(session, key);
        if (fromSession !== null) {
          if (trySet(persistent, key, fromSession)) tryRemove(session, key);
          return fromSession;
        }
      }

      return memoryStore.get(key) ?? null;
    },

    setItem(key: string, value: string): void {
      if (isOAuthVerifierKey(key)) {
        if (trySet(webStorage('sessionStorage'), key, value)) {
          memoryStore.delete(key);
          tryRemove(webStorage('localStorage'), key);
        } else if (trySet(webStorage('localStorage'), key, value)) {
          memoryStore.delete(key);
        } else {
          memoryStore.set(key, value);
        }
        return;
      }

      if (trySet(webStorage('localStorage'), key, value)) {
        memoryStore.delete(key);
      } else if (trySet(webStorage('sessionStorage'), key, value)) {
        // Keep the active tab usable when durable storage is blocked.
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
/** @deprecated Use createPersistentAuthStorage. Kept for existing importers. */
export const createSessionAuthStorage = createPersistentAuthStorage;

/**
 * Migrate tab-only and legacy Supabase session keys to the current durable key.
 * An active tab's old sessionStorage value is authoritative over a stale
 * localStorage copy. A source is removed only after its destination write
 * succeeds. PKCE verifier keys move in the opposite direction and stay
 * tab-scoped.
 */
export function migrateSessionAuthTokens(currentKey: string = AUTH_STORAGE_KEY): number {
  const session = webStorage('sessionStorage');
  const persistent = webStorage('localStorage');
  if (!persistent) return 0;

  let migrated = 0;
  const sessionCandidates = storageKeys(session)
    .filter((key) => key === currentKey || isLegacySessionTokenKey(key))
    .sort((a, b) => Number(b === currentKey) - Number(a === currentKey));

  // Preserve the old adapter's sessionStorage-first precedence during upgrade.
  const activeSessionKey = sessionCandidates.find((key) => tryGet(session, key) !== null);
  if (activeSessionKey) {
    const value = tryGet(session, activeSessionKey);
    if (value !== null && trySet(persistent, currentKey, value)) {
      tryRemove(session, activeSessionKey);
      migrated += 1;
    }
  }

  // If no tab-scoped session was available, adopt the oldest default supabase-js
  // key into the current application key. Existing app-specific localStorage
  // sessions already use currentKey and are intentionally left in place.
  let durableCurrent = tryGet(persistent, currentKey);
  if (durableCurrent === null) {
    const legacyPersistentKey = storageKeys(persistent).find((key) => key !== currentKey && /^sb-[a-z0-9]+-auth-token(\.\d+)?$/.test(key));
    if (legacyPersistentKey) {
      const value = tryGet(persistent, legacyPersistentKey);
      if (value !== null && trySet(persistent, currentKey, value)) {
        tryRemove(persistent, legacyPersistentKey);
        migrated += 1;
        durableCurrent = value;
      }
    }
  }

  // Once the selected current session is durable, remove obsolete duplicate
  // token keys from both stores. Do not delete any source if the durable write
  // failed: keeping an old session is safer than silently losing it.
  if (durableCurrent !== null) {
    for (const key of storageKeys(persistent)) {
      if (key !== currentKey && /^sb-[a-z0-9]+-auth-token(\.\d+)?$/.test(key)) tryRemove(persistent, key);
    }
    for (const key of storageKeys(session).filter(isLegacySessionTokenKey)) {
      tryRemove(session, key);
    }
  }

  // Supabase derives the PKCE key from storageKey. Re-home legacy verifier
  // names to the exact current key while keeping the value in sessionStorage.
  // The verifier is short-lived OAuth transaction state, not a login token.
  if (session) {
    const currentVerifierKey = `${currentKey}-code-verifier`;
    for (const key of storageKeys(session).filter(isOAuthVerifierKey)) {
      if (key === currentVerifierKey) continue;
      const value = tryGet(session, key);
      if (value !== null) {
        if (tryGet(session, currentVerifierKey) === null) {
          if (trySet(session, currentVerifierKey, value)) {
            tryRemove(session, key);
            migrated += 1;
          }
        } else {
          tryRemove(session, key);
        }
      }
    }
    const persistentVerifierKeys = storageKeys(persistent)
      .filter(isOAuthVerifierKey)
      .sort((a, b) => Number(b === currentVerifierKey) - Number(a === currentVerifierKey));
    for (const key of persistentVerifierKeys) {
      const value = tryGet(persistent, key);
      if (value === null) continue;
      if (tryGet(session, currentVerifierKey) !== null) {
        tryRemove(persistent, key);
      } else if (trySet(session, currentVerifierKey, value)) {
        tryRemove(persistent, key);
        migrated += 1;
      }
    }
  }

  // If enumeration is unavailable, still perform the known current-key move.
  if (!sessionCandidates.length && session) {
    const value = tryGet(session, currentKey);
    if (value !== null && trySet(persistent, currentKey, value)) {
      tryRemove(session, currentKey);
      migrated += 1;
    }
  }

  return migrated;
}

/** @deprecated Use migrateSessionAuthTokens. Kept for existing importers. */
export const removeLegacyAuthTokens = migrateSessionAuthTokens;

/** True when a persisted Supabase session exists; also performs safe legacy migration. */
export function hasPersistedAuthSession(storageKey: string = AUTH_STORAGE_KEY): boolean {
  try {
    migrateSessionAuthTokens(storageKey);
    return createPersistentAuthStorage().getItem(storageKey) !== null;
  } catch {
    return false;
  }
}
