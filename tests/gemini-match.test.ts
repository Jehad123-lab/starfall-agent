import { test } from "node:test";
import assert from "node:assert/strict";
import { matchToolLocally, type ToolCandidate } from "../src/gemini";

const tool = (name: string, description: string): ToolCandidate => ({
  serverId: "s1", serverName: "Phone", tool: name, description, inputSchema: {},
});

test("substring inside another word is not a match", () => {
  // "cat" is inside "location"; "app" is inside "apple".
  assert.equal(matchToolLocally("show cat pictures", [tool("track_location", "track device location")]), null);
  assert.equal(matchToolLocally("open the app", [tool("play_apple_music", "play apple music")]), null);
});

test("real word matches still work and rank by hits", () => {
  const tools = [tool("get_weather", "current weather forecast"), tool("open_app", "open an app")];
  assert.equal(matchToolLocally("open the app", tools)?.tool, "open_app");
  assert.equal(matchToolLocally("weather forecast please", tools)?.tool, "get_weather");
  assert.equal(matchToolLocally("something unrelated entirely", tools), null);
});
