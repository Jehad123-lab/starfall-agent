/**
 * Every localStorage key Starfall owns — one registry (DX refactor
 * 2026-12-21). Values are frozen: renaming a value would orphan saved
 * user state, so only add new keys, never change existing ones.
 * index.html boot script mirrors themeMode/preferredName/greetingName
 * literally (it runs before any bundle) — keep those three in sync.
 */
export const STORAGE_KEYS = {
  themeMode: "starfall.themeMode",
  preferredName: "starfall.preferredName",
  greetingName: "starfall.greetingName",
  connectorSync: "starfall.connectorSync.v1",
  autoSyncQueue: "starfall.autoSyncQueue.v1",
  autoSyncLock: "starfall.autoSyncLock.v1",
  voice: "starfall-voice",
  voiceDefaultV2: "starfall.voiceDefault.v2",
  thinking: "starfall-thinking",
} as const;
