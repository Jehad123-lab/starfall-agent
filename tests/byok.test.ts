import { test } from "node:test";
import assert from "node:assert/strict";

// Minimal fake IndexedDB: one shared Map. Reads are delayed so two
// concurrent first-time saves both observe "no wrapping key yet" —
// the exact interleaving that used to lose one secret.
const store = new Map<string, unknown>();

function fakeRequest<T>(result: () => T, delay = 0) {
  const req: Record<string, unknown> = {};
  setTimeout(() => {
    req.result = result();
    (req.onsuccess as (() => void) | undefined)?.();
  }, delay);
  return req;
}

(globalThis as Record<string, unknown>).indexedDB = {
  open() {
    const req: Record<string, unknown> = {};
    setTimeout(() => {
      req.result = {
        createObjectStore() { /* exists */ },
        transaction() {
          const tx: Record<string, unknown> = {};
          tx.objectStore = () => ({
            get: (key: string) => fakeRequest(() => store.get(key), 10),
            put: (value: unknown, key: string) => {
              const r = fakeRequest(() => { store.set(key, value); return key; });
              setTimeout(() => (tx.oncomplete as (() => void) | undefined)?.(), 1);
              return r;
            },
            delete: (key: string) => fakeRequest(() => { store.delete(key); return undefined; }),
          });
          return tx;
        },
        close() { /* noop */ },
      };
      (req.onsuccess as (() => void) | undefined)?.();
    }, 0);
    return req;
  },
};

test("two concurrent first saves both stay readable", async () => {
  const { saveSecret, loadSecret } = await import("../src/byok");
  await Promise.all([
    saveSecret("first", "alpha-secret"),
    saveSecret("second", "beta-secret"),
  ]);
  assert.equal(await loadSecret("first"), "alpha-secret");
  assert.equal(await loadSecret("second"), "beta-secret");
});

test("later saves and overwrites still work", async () => {
  const { saveGeminiKey, loadGeminiKey, saveSecret, loadSecret, removeSecret } = await import("../src/byok");
  await saveGeminiKey("gemini-key-1234");
  assert.equal(await loadGeminiKey(), "gemini-key-1234");
  await saveSecret("first", "alpha-v2");
  assert.equal(await loadSecret("first"), "alpha-v2");
  await removeSecret("first");
  assert.equal(await loadSecret("first"), null);
});
