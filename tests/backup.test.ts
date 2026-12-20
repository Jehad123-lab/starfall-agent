import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MEMORY_SETTINGS, exportBackup, mergeBackupState, previewBackup,
  type MemoryState, type ScheduleRecord,
} from "../src/memory";

const schedule = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: "sch_1", title: "Call maa", actionText: "call maa", kind: "time",
  recurrence: "weekdays", time: "21:00", days: [1,2,3,4,5], onceAt: null,
  timezone: "Asia/Dhaka", enabled: true, trusted: true, nextRunAt: 123,
  lastRunAt: null, eventServerId: "", eventTool: "", eventCondition: "",
  pollMinutes: 15, createdAt: 1, updatedAt: 2, cloud: true, ...over,
});
const state = (): MemoryState => ({
  records: [
    { id: "m1", kind: "preference", text: "Likes tea", createdAt: 1, updatedAt: 2, source: "you said", confidence: 0.9 },
    { id: "m2", kind: "profile", text: "", createdAt: 1, updatedAt: 2, source: "you said", confidence: 0.9, deleted: true },
  ],
  schedules: [schedule(), schedule({ id: "sch_2", title: "Gone", deleted: true })],
  messages: [{ id: "x", text: "private queued", createdAt: 1 }],
  settings: { ...DEFAULT_MEMORY_SETTINGS, autoSave: false, cloudEnabled: true, cloudKeyVault: true, syncServerId: "srv" },
});

test("full backup carries memory + schedules + safe settings, never secrets/cloud flags/messages", () => {
  const json = exportBackup(state(), new Date("2026-12-21T00:00:00Z"));
  const parsed = JSON.parse(json);
  assert.equal(parsed.app, "starfall-backup");
  assert.equal(parsed.version, 2);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.schedules.length, 1);
  assert.deepEqual(parsed.settings, { enabled: true, autoSave: false, schedulesPaused: false });
  assert.ok(!json.includes("private queued"));
  assert.ok(!json.includes("cloudKeyVault"));
});

test("preview sanitizes: secret/invalid skipped, imported routines untrusted + local, event paused", () => {
  const preview = previewBackup(JSON.stringify({
    app: "starfall-backup", version: 2,
    records: [
      { id: "a", kind: "preference", text: "Likes tea", createdAt: 1, updatedAt: 2, source: "you said", confidence: 2 },
      { id: "b", kind: "profile", text: "password is hunter2", createdAt: 1, updatedAt: 2, source: "you said", confidence: 0.9 },
      { id: "c", kind: "nope", text: "x" },
    ],
    schedules: [
      schedule(),
      schedule({ id: "bad", time: "25:99" }),
      schedule({ id: "ev", kind: "event", eventCondition: "new mail", eventServerId: "old-phone", enabled: true }),
    ],
    settings: { enabled: false, cloud24: true, cloudKeyVault: true },
  }));
  assert.equal(preview.records.length, 1);
  assert.equal(preview.records[0].confidence, 1);
  assert.equal(preview.skippedRecords, 2);
  assert.equal(preview.schedules.length, 2);
  assert.equal(preview.skippedSchedules, 1);
  assert.ok(preview.schedules.every((s) => s.trusted === false && !s.cloud));
  assert.equal(preview.schedules.find((s) => s.kind === "event")?.enabled, false);
  assert.deepEqual(preview.settings, { enabled: false });
  assert.ok(preview.warnings.length >= 2);
});

test("merge dedupes records and schedules, applies safe settings, keeps current messages", () => {
  const current = state();
  const preview = previewBackup(exportBackup(state()));
  const merged = mergeBackupState(current, preview);
  assert.equal(merged.addedRecords, 0);
  assert.equal(merged.addedSchedules, 0);
  assert.equal(merged.state.messages.length, 1);
  assert.equal(merged.state.settings.autoSave, false);
  const fresh: MemoryState = { records: [], schedules: [], messages: [], settings: { ...DEFAULT_MEMORY_SETTINGS } };
  const restored = mergeBackupState(fresh, preview);
  assert.equal(restored.addedRecords, 1);
  assert.equal(restored.addedSchedules, 1);
  assert.notEqual(restored.state.schedules[0].id, "sch_1");
});

test("old v1 memory export still previews; garbage and future versions throw plainly", () => {
  const v1 = previewBackup(JSON.stringify({ app: "starfall-memory", version: 1, records: state().records.slice(0,1) }));
  assert.equal(v1.records.length, 1);
  assert.equal(v1.schedules.length, 0);
  assert.throws(() => previewBackup("{}"), /does not look like a Starfall backup/);
  assert.throws(() => previewBackup(JSON.stringify({ app: "starfall-backup", version: 99, records: [] })), /newer Starfall/);
});
