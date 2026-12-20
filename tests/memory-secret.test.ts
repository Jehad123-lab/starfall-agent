import { test } from "node:test";
import assert from "node:assert/strict";
import { looksSecret } from "../src/memory";

test("snake_case credential names are refused", () => {
  for (const s of [
    "access_token: abcdefghij",
    "refresh_token is xyz",
    "client_secret = hunter2hunter2",
    "my_password is correcthorsebattery",
    "auth-token: abcdefghij",
  ]) assert.equal(looksSecret(s), true, s);
});

test("ordinary memories still pass", () => {
  for (const s of ["Likes tea without sugar", "Name is Jehad"])
    assert.equal(looksSecret(s), false, s);
});
