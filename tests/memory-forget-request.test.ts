import { test } from "node:test";
import assert from "node:assert/strict";
import { isForgetRequest } from "../src/memory";

test("negated forget is a remember request, not a delete", () => {
  for (const s of [
    "don't forget that my keys are in the drawer",
    "do not forget this address",
    "never forget that I like tea",
    "please dont forget that",
  ]) assert.equal(isForgetRequest(s), false, s);
});

test("real forget requests still match", () => {
  for (const s of ["forget that", "forget this please", "forget everything", "forget all of it"])
    assert.equal(isForgetRequest(s), true, s);
  assert.equal(isForgetRequest("I forgot that yesterday"), false);
});
