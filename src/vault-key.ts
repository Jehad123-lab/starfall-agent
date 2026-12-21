// Single-flight resolver for the on-device vault wrapping key.
//
// Root cause this prevents: on a fresh device, many startup reads/writes hit
// the vault at once. Each caller that found no wrapping key generated its
// own and saved it; the last save won, and every secret encrypted under a
// losing key became permanently undecryptable (loadSecret then returns null,
// which reads as "Not connected"). Slow phones widen that race window.
// One shared in-flight promise per tab + a cross-tab lock (Web Locks where
// available) means exactly one key is ever generated.

export interface VaultKeyDeps<K> {
  load: () => Promise<K | null>;
  save: (key: K) => Promise<void>;
  generate: () => Promise<K>;
  /** Cross-tab mutex (navigator.locks.request) when available. */
  lock?: <T>(run: () => Promise<T>) => Promise<T>;
}

export function createVaultKeyResolver<K>(deps: VaultKeyDeps<K>): () => Promise<K> {
  let inflight: Promise<K> | null = null;
  return () => {
    if (!inflight) {
      const resolveOnce = async (): Promise<K> => {
        const existing = await deps.load();
        if (existing) return existing;
        const key = await deps.generate();
        await deps.save(key);
        // If another tab won the write race despite the lock being absent,
        // adopt the stored key so future secrets stay decryptable.
        return (await deps.load()) ?? key;
      };
      inflight = (deps.lock ? deps.lock(resolveOnce) : resolveOnce()).catch((err) => {
        inflight = null; // a failed attempt must not poison later calls
        throw err;
      });
    }
    return inflight;
  };
}
