// Mock-only Live model/voice default tests. No network or API key.
import assert from "node:assert/strict";
import {
  LIVE_MODEL,
  DEFAULT_VOICE,
  LIVE_VOICES,
  resolveVoiceDefault,
  buildLiveSetup,
} from "../src/live-config.ts";

// Gemini Live 1 is Google's recommended production upgrade from Gemini 4
// Live (same paid list prices, better tool completion + voice consistency).
assert.equal(LIVE_MODEL, "gemini-live-1");
assert.equal(DEFAULT_VOICE, "Nika");
assert.equal(LIVE_VOICES[0], "Nika");

// New device: Nika. Old default Kore migrates once to Nika. A voice the
// person picked themselves (anything else) is kept. After migration an
// explicit Kore choice sticks.
assert.equal(resolveVoiceDefault(null, false), "Nika");
assert.equal(resolveVoiceDefault("Kore", false), "Nika");
assert.equal(resolveVoiceDefault("Puck", false), "Puck");
assert.equal(resolveVoiceDefault("Kore", true), "Kore");
assert.equal(resolveVoiceDefault(null, true), "Nika");

// Setup frame mock: exact BidiGenerateContent shape, Live 1 + Nika.
const setup = buildLiveSetup({
  voice: DEFAULT_VOICE,
  thinking: "MINIMAL",
  systemInstruction: "mock instruction",
  declarations: [{ name: "propose_action" }],
});
assert.equal(setup.setup.model, "models/gemini-live-1");
assert.equal(
  setup.setup.generationConfig.speechConfig.voiceConfig
    .prebuiltVoiceConfig.voiceName,
  "Nika",
);
assert.deepEqual(setup.setup.generationConfig.responseModalities, ["AUDIO"]);
assert.equal(setup.setup.generationConfig.thinkingConfig.thinkingLevel, "MINIMAL");
assert.equal(setup.setup.systemInstruction.parts[0].text, "mock instruction");
assert.equal(setup.setup.tools[0].functionDeclarations[0].name, "propose_action");
assert.deepEqual(setup.setup.inputAudioTranscription, {});
assert.deepEqual(setup.setup.outputAudioTranscription, {});

console.log("live defaults mock tests passed (14)");
