import { test } from "node:test";
import assert from "node:assert/strict";
import { rateLimited, rateLimitSize } from "../api/memory";

test("limit still trips after 60 hits in a minute", () => {
  let limited = false;
  for (let i = 0; i < 61; i++) limited = rateLimited("ip:vault-a", 1_000_000);
  assert.equal(limited, true);
  assert.equal(rateLimited("ip:vault-b", 1_000_000), false);
});

test("expired entries are swept instead of growing forever", () => {
  for (let i = 0; i < 1005; i++) rateLimited(`ip${i}:vault${i}`, 2_000_000);
  // A minute later every entry above is expired; one new hit sweeps them.
  rateLimited("fresh:vault", 2_000_000 + 61_000);
  assert.ok(rateLimitSize() <= 2, `expected swept map, got ${rateLimitSize()} entries`);
});
