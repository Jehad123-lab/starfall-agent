import { test } from "node:test";
import assert from "node:assert/strict";
import { inferScope, isDestructive } from "../src/mcp";

test("execute/run/shell tools are destructive, never read", () => {
  for (const name of ["execute_command", "run_shell", "exec", "shell", "run_script", "invoke_action"]) {
    assert.ok(isDestructive(inferScope(name)), `${name} -> ${inferScope(name)}`);
  }
});

test("mutating verbs are not read scope", () => {
  for (const name of ["move_file", "rename_file", "upload_file", "update_record", "append_note", "install_app", "archive_mail", "modify_settings"]) {
    assert.notEqual(inferScope(name), "read", `${name} -> read`);
  }
});

test("plain read tools stay read", () => {
  for (const name of ["get_weather", "list_files", "read_file", "search_mail", "fetch_page", "check_status"]) {
    assert.equal(inferScope(name), "read", `${name} -> ${inferScope(name)}`);
  }
});

test("known scopes unchanged", () => {
  assert.equal(inferScope("delete_file"), "delete");
  assert.equal(inferScope("send_message"), "send");
  assert.equal(inferScope("type_text"), "type");
  assert.equal(inferScope("click_button"), "click");
});
