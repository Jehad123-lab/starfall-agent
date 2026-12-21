// Upsy nested apps: some hands live INSIDE Upsy, not as top-level tools.
// Shifat's phone is connected to Upsy as the "My phone" app, so Upsy's
// tool list only shows app_tools/app_call — the phone_* tools appear only
// after app_tools {app}. The dispatcher expands them (see dispatcher.ts)
// so Decision 2 can actually choose a phone tool. Pure parsing here.

export interface UpsyApp { id: string; name: string }
export interface NestedTool { name: string; description: string; inputSchema: Record<string, unknown> }

/** Phone-control intent: expand nested phone tools before deciding. */
export function isPhoneIntent(text: string, suggestedTool?: string): boolean {
  if (suggestedTool?.startsWith("phone_")) return true;
  return /\b(phone|android|droidpod|my device|screen|tap|swipe|notification|whatsapp)\b/i.test(text)
    && /\b(phone|android|device|upsy|control|tap|open|screen|notification)\b/i.test(text);
}

/** Parse app_tools list text: "- mcp-xxxx: My phone, the user's own MCP server" */
export function parseUpsyApps(result: string): UpsyApp[] {
  const apps: UpsyApp[] = [];
  for (const line of result.split("\n")) {
    const m = line.match(/^-\s+([\w-]+):\s+([^,]+)/);
    if (m) apps.push({ id: m[1], name: m[2].trim() });
  }
  return apps;
}

export function findPhoneApp(apps: UpsyApp[]): UpsyApp | undefined {
  return apps.find((a) => /phone|android|droid/i.test(a.name));
}

/** Parse app_tools {app} result: JSON array of {name, description, inputSchema}. */
export function parseNestedTools(result: string): NestedTool[] {
  try {
    const start = result.indexOf("[");
    if (start < 0) return [];
    const parsed = JSON.parse(result.slice(start)) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t): t is Record<string, unknown> =>
        !!t && typeof t === "object" && typeof (t as { name?: unknown }).name === "string")
      .map((t) => ({
        name: t.name as string,
        description: typeof t.description === "string" ? t.description : "",
        inputSchema: (t.inputSchema && typeof t.inputSchema === "object"
          ? t.inputSchema : {}) as Record<string, unknown>,
      }));
  } catch { return []; }
}

/** Nested tools that must wait for a spoken yes (send/type/delete class). */
export function nestedDestructive(toolName: string): boolean {
  return /reply|send|type|delete|remove|post|submit|pay|buy|share|transfer/i.test(toolName);
}
