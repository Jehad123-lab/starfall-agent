import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSyncCode } from "../api/mcp-server";

// Must match the PWA's normalizeSyncCode in src/memory.ts exactly:
// trim, lowercase, remove ALL whitespace. The sync code derives the
// vault address and encryption key, so any difference = wrong vault.
test("sync code normalization matches the PWA", () => {
  assert.equal(normalizeSyncCode("  Starfall-ABCDE FGHIJ-KLMNP-QRSTU-VWXYZ "), "starfall-abcdefghij-klmnp-qrstu-vwxyz");
  assert.equal(normalizeSyncCode("starfall-abcde\tfghij\nklmnp"), "starfall-abcdefghijklmnp");
  assert.equal(normalizeSyncCode("STARFALL-ABCDE-FGHIJ"), "starfall-abcde-fghij");
  assert.equal(normalizeSyncCode(""), "");
});
