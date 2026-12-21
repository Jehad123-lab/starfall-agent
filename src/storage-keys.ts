/**
 * Every localStorage key Starfall owns — one registry (DX refactor
 * 2026-12-21). Values are frozen: renaming a value would orphan saved
 * user state, so only add new keys, never change existing ones.
 * index.html boot script mirrors themeMode literally (it runs before
 * any bundle, for the 3D logo loader background) — keep it in sync.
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
  /** Per-account thread cache prefix: starfall.thread.v1.<login|guest> (src/thread.ts). */
  threadPrefix: "starfall.thread.v1.",
} as const;
