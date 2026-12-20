import { test } from "node:test";
import assert from "node:assert/strict";
import { recallMemories, type MemoryRecord } from "../src/memory";

const rec = (id: string, kind: MemoryRecord["kind"], text: string): MemoryRecord => ({
  id, kind, text, createdAt: 0, updatedAt: 0, source: "you said", confidence: 1,
});
const records = [
  rec("1", "profile", "Name is Jehad, lives in Dhaka"),
  rec("2", "preference", "Likes tea without sugar"),
  rec("3", "episode", "Phone number changed last week"),
];

test("zero keyword match returns nothing, even profile/preference", () => {
  // The forget flow deletes everything recall returns (limit 20), so a
  // zero-match profile record here means "forget X" deletes the profile.
  const found = recallMemories(records, "forget my passport details", 20);
  assert.deepEqual(found, []);
});

test("matching records still recall, profile bonus only boosts matches", () => {
  const found = recallMemories(records, "what is my name", 20);
  assert.deepEqual(found.map((r) => r.id), ["1"]);
  const tea = recallMemories(records, "tea", 20);
  assert.deepEqual(tea.map((r) => r.id), ["2"]);
});
