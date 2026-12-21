// Mock-only background Live tests. No mic, network, or API key.
import assert from "node:assert/strict";
import {
  backgroundLiveStatus,
  shouldResumeBackgroundAudio,
  shouldReacquireWakeLock,
  micWorkletSource,
  BACKGROUND_LIVE_LIMITS,
} from "../src/background-live.ts";

// Hidden/minimized never ends an active session by itself.
assert.equal(backgroundLiveStatus(true, true), "Listening in background…");
assert.equal(backgroundLiveStatus(false, true), "Listening…");
assert.equal(backgroundLiveStatus(true, false), null);
assert.equal(backgroundLiveStatus(false, false), null);

// Suspended/interrupted audio resumes unless the person stopped Live.
assert.equal(shouldResumeBackgroundAudio("suspended", false), true);
assert.equal(shouldResumeBackgroundAudio("interrupted", false), true);
assert.equal(shouldResumeBackgroundAudio("running", false), false);
assert.equal(shouldResumeBackgroundAudio("suspended", true), false);
assert.equal(shouldResumeBackgroundAudio("closed", false), false);

// Wake lock is reacquired only for a visible, still-listening page.
// (It auto-releases when hidden; background listening must not need it.)
assert.equal(shouldReacquireWakeLock(false, true, false), true);
assert.equal(shouldReacquireWakeLock(true, true, false), false);
assert.equal(shouldReacquireWakeLock(false, false, false), false);
assert.equal(shouldReacquireWakeLock(false, true, true), false);

// Mic capture runs on the audio rendering thread, not throttled timers.
const source = micWorkletSource();
assert.match(source, /registerProcessor\("starfall-mic"/);
assert.match(source, /class StarfallMic extends AudioWorkletProcessor/);
assert.match(source, /postMessage/);

// Honest platform limits are part of the contract, never overclaimed.
assert.match(BACKGROUND_LIVE_LIMITS, /closing the tab/i);
assert.match(BACKGROUND_LIVE_LIMITS, /operating system/i);

console.log("background live mock tests passed (17)");
