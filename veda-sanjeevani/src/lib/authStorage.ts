/**
 * Persistent browser auth storage for the Veda Sanjeevani admin SPA.
 * Supabase Auth owns refresh-token rotation. localStorage is durable across
 * browser restarts; sessionStorage is read only to migrate the old tab-scoped
 * session written by the previous build. Passwords and privileged keys are
 * never stored here.
 */
const LEGACY_AUTH_KEY_PATTERNS = [
  /^sb-[a-z0-9]+-auth-token(\.\d+)?$/,
  /^sb-[a-z0-9]+-auth-token-code-verifier$/,
  /^vedaanjeevani_supabase_session$/,
  /^veda_supabase_session$/,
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
  try { const value = storage.getItem(key); return typeof value === 'string' ? value : null; } catch { return null; }
};
const trySet = (storage: WebStorage | null, key: string, value: string): boolean => {
  if (!storage) return false;
  try { storage.setItem(key, value); return true; } catch { return false; }
};
const tryRemove = (storage: WebStorage | null, key: string): void => {
  if (!storage) return;
  try { storage.removeItem(key); } catch { /* storage may be restricted */ }
};

export function createPersistentAuthStorage() {
  return {
    getItem(key: string): string | null {
      const persistent = tryGet(webStorage('localStorage'), key);
      if (persistent !== null) {
        memoryStore.delete(key);
        return persistent;
      }
      const memory = memoryStore.get(key);
      if (memory !== undefined) return memory;
      const tabStore = webStorage('sessionStorage');
      const legacy = tryGet(tabStore, key);
      if (legacy !== null) {
        if (trySet(webStorage('localStorage'), key, legacy)) tryRemove(tabStore, key);
        return legacy;
      }
      return null;
    },
    setItem(key: string, value: string): void {
      if (trySet(webStorage('localStorage'), key, value)) {
        memoryStore.delete(key);
        tryRemove(webStorage('sessionStorage'), key);
      } else if (trySet(webStorage('sessionStorage'), key, value)) {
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

/** @deprecated Import-compatible alias; this adapter is now durable. */
export const createSessionAuthStorage = createPersistentAuthStorage;

/** Move previous-build sessionStorage tokens to localStorage without data loss. */
export function removeLegacyAuthTokens(): number {
  const persistent = webStorage('localStorage');
  const tabStore = webStorage('sessionStorage');
  if (!tabStore) return 0;
  let migrated = 0;
  try {
    const length = (tabStore as Partial<Storage>).length;
    const count = typeof length === 'number' ? length : NaN;
    if (!Number.isFinite(count) || typeof (tabStore as Partial<Storage>).key !== 'function') return 0;
    const keys: string[] = [];
    for (let index = 0; index < count; index += 1) {
      try {
        const key = (tabStore as Partial<Storage>).key!(index);
        if (key && isLegacyAuthStorageKey(key)) keys.push(key);
      } catch { /* storage may be restricted */ }
    }
    for (const key of keys) {
      const value = tryGet(tabStore, key);
      if (value !== null) {
        const durableValue = tryGet(persistent, key);
        if (durableValue !== null) {
          tryRemove(tabStore, key);
        } else if (trySet(persistent, key, value)) {
          tryRemove(tabStore, key);
          migrated += 1;
        }
      }
    }
  } catch { /* storage unavailable */ }
  return migrated;
}
