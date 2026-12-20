import { test } from "node:test";
import assert from "node:assert/strict";
import { b64, unb64 } from "../src/memory";

test("base64 round-trips small payloads", () => {
  const bytes = new TextEncoder().encode("starfall memory");
  assert.deepEqual(unb64(b64(bytes)), bytes);
  assert.equal(b64(new Uint8Array(0)), "");
});

test("base64 round-trips a large sync payload without stack overflow", () => {
  // A few hundred memory records encrypt to well over 300 KB of ciphertext;
  // spreading that into String.fromCharCode throws RangeError.
  const bytes = new Uint8Array(400_000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  assert.deepEqual(unb64(b64(bytes)), bytes);
});
