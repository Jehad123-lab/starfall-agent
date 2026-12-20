// BYOK vault — the user's own free Gemini key, stored only on this device.
// WebCrypto AES-GCM wrapping key is non-extractable and lives as a live
// CryptoKey in IndexedDB; the Gemini key is stored only as ciphertext.
// Plaintext exists briefly in memory when calling Google APIs, nowhere else.
// Honest limit: any script on this origin could use the key (XSS), which is
// why Starfall ships a strict CSP and zero third-party scripts.

const DB_NAME = "starfall-vault";
const STORE = "kv";
const WRAP_KEY = "wrap-key";
const SECRET = "gemini-key-ciphertext";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = run(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function getOrCreateWrappingKey(): Promise<CryptoKey> {
  const existing = await idb<CryptoKey | undefined>("readonly", (s) => s.get(WRAP_KEY));
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await idb("readwrite", (s) => s.put(key, WRAP_KEY));
  return key;
}

// One wrapping key per vault, ever. Two concurrent first saves used to
// both see "no key yet", generate different keys, and the second put
// overwrote the first — secrets encrypted under the loser became
// unreadable. Share one in-flight promise in this tab, and take a Web
// Lock so two tabs racing the first save also agree on one key.
let wrappingKeyPromise: Promise<CryptoKey> | null = null;

function wrappingKey(): Promise<CryptoKey> {
  if (!wrappingKeyPromise) {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    const run = (async () =>
      locks
        ? locks.request("starfall-vault-wrap-key", getOrCreateWrappingKey)
        : getOrCreateWrappingKey())();
    const promise = run.catch((err) => {
      if (wrappingKeyPromise === promise) wrappingKeyPromise = null; // let a later call retry
      throw err;
    });
    wrappingKeyPromise = promise;
  }
  return wrappingKeyPromise;
}

export async function saveGeminiKey(plaintext: string): Promise<void> {
  const key = await wrappingKey();
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext.trim()),
  );
  await idb("readwrite", (s) => s.put({ iv, cipher }, SECRET));
  // Ask the browser not to evict the vault (best effort; Safari may refuse).
  try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
}

export async function loadGeminiKey(): Promise<string | null> {
  try {
    const record = await idb<{ iv: Uint8Array; cipher: ArrayBuffer } | undefined>("readonly", (s) => s.get(SECRET));
    if (!record) return null;
    const key = await wrappingKey();
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(record.iv) }, key, record.cipher);
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export async function hasGeminiKey(): Promise<boolean> {
  const record = await idb<unknown>("readonly", (s) => s.get(SECRET));
  return Boolean(record);
}

export async function removeGeminiKey(): Promise<void> {
  await idb("readwrite", (s) => s.delete(SECRET));
}

export const maskKey = (key: string) => (key.length > 8 ? `••••••••${key.slice(-4)}` : "••••");

/** Generic encrypted on-device secret (MCP tokens/headers/config). */
export async function saveSecret(name: string, plaintext: string): Promise<void> {
  const key = await wrappingKey();
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  await idb("readwrite", (s) => s.put({ iv, cipher }, `secret:${name}`));
}
export async function loadSecret(name: string): Promise<string | null> {
  try {
    const record = await idb<{ iv: Uint8Array; cipher: ArrayBuffer } | undefined>("readonly", (s) => s.get(`secret:${name}`));
    if (!record) return null;
    const key = await wrappingKey();
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(record.iv) }, key, record.cipher);
    return new TextDecoder().decode(plain);
  } catch { return null; }
}
export async function removeSecret(name: string): Promise<void> {
  await idb("readwrite", (s) => s.delete(`secret:${name}`));
}
