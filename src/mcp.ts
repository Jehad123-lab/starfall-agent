// Starfall hands = MCP servers. No pod code lives here.
// Official MCP TypeScript SDK, Streamable HTTP client transport, so any MCP
// server works realtime: DroidPod first, WinPod, BrowserPod, Playwright MCP,
// Filesystem MCP (read-only), or anything the user adds. Presets are just
// name + URL fields. Trust gate: pairing token (session memory only),
// per-server tool allowlist + scopes, pause/revoke, action log, voice
// confirm for destructive tools. Decision 2 validates before each call.
// Official MCP SDK is lazy-loaded on first pairing, keeping the lite
// voice shell small and fast on weak phones.
type McpClient = {
  connect: (transport: unknown) => Promise<void>;
  listTools: () => Promise<{ tools: { name: string; description?: string; inputSchema?: unknown }[] }>;
  callTool: (params: { name: string; arguments: Record<string, unknown> }) =>
    Promise<{ content?: unknown; isError?: boolean }>;
  close: () => Promise<void>;
};

export type McpScope = "read" | "click" | "type" | "send" | "delete";
export const ALL_SCOPES: McpScope[] = ["read", "click", "type", "send", "delete"];

export interface McpToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  scope: McpScope;
  allowed: boolean;
}

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  token: string; // encrypted on-device only, never logged/committed
  headers: string; // optional custom headers, "Name: value" per line, encrypted on-device
  proxyUrl: string; // optional user-configured proxy if server CORS blocks browser
  scopes: McpScope[];
  paused: boolean;
  status: "not-tested" | "connecting" | "connected" | "unreachable" | "needs-https";
  tools: McpToolInfo[];
  note: string;
  route?: string; // "direct" | "via Starfall proxy" — honest UI label
}

export const MCP_PRESETS: { name: string; url: string; note: string }[] = [
  { name: "DroidPod — Android hands", url: "", note: "Your Android phone as hands. Paste its HTTPS MCP address (Tailscale works well)." },
  { name: "Remote MCP — your server", url: "", note: "Paste your own HTTPS MCP address, e.g. https://your-mcp.example.com/mcp — memory, mail, calendar, Drive and connected apps. Browser CORS may block direct calls; Starfall relay retries automatically." },
  { name: "WinPod — Windows hands", url: "", note: "Your spare Windows PC. Paste its HTTPS MCP address." },
  { name: "BrowserPod — browser hands", url: "", note: "Your browser. Paste its HTTPS MCP address." },
  { name: "Playwright MCP — web hands", url: "", note: "Example target: Microsoft Playwright MCP, bridged to HTTPS (e.g. via Supergateway)." },
  { name: "Filesystem MCP — read-only files", url: "", note: "Example target: official Filesystem MCP, read-only scope. Bridge stdio to HTTPS with Supergateway." },
];

/** Guess a tool's risk scope from its name — user allowlist + confirm still apply. */
export function inferScope(toolName: string): McpScope {
  const n = toolName.toLowerCase();
  if (/delete|remove|uninstall|wipe|erase|drop|kill/.test(n)) return "delete";
  if (/send|post|publish|submit|pay|buy|transfer|share/.test(n)) return "send";
  if (/type|write|input|fill|paste|set_|edit|create|save/.test(n)) return "type";
  if (/click|tap|press|scroll|swipe|open|launch|navigate|back|home/.test(n)) return "click";
  return "read";
}

export const isDestructive = (scope: McpScope) => scope === "delete" || scope === "send";

const clients = new Map<string, { client: McpClient }>();
const connecting = new Map<string, Promise<McpClient>>();
let sdkPromise: Promise<unknown> | null = null;
/** Preload MCP SDK chunk while user is still speaking — first call feels instant. */
export function preloadMcpSdk(): void {
  sdkPromise ??= Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
  ]).catch(() => null);
}
/** Warm a persistent session + refresh tools in background. No re-initialize per call. */
export async function warmMcp(server: McpServerConfig): Promise<McpToolInfo[] | null> {
  if (!server.url || server.paused) return null;
  try { return await listMcpTools(server); } catch { return null; }
}

async function connect(server: McpServerConfig): Promise<McpClient> {
  const existing = clients.get(server.id);
  if (existing) return existing.client;
  // Concurrent first connects (warm + list + call racing) used to each
  // open a session; the loser leaked, never closed. Share one attempt.
  const inFlight = connecting.get(server.id);
  if (inFlight) return inFlight;
  const attempt = connectOnce(server).finally(() => {
    if (connecting.get(server.id) === attempt) connecting.delete(server.id);
  });
  connecting.set(server.id, attempt);
  return attempt;
}

async function connectOnce(server: McpServerConfig): Promise<McpClient> {
  if (!server.url) throw new Error("Add the server address first.");
  let url: URL;
  try { url = new URL(server.url); } catch { throw new Error("That address does not look right."); }
  const isLocalhost = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !isLocalhost) {
    throw new Error("Hands servers need HTTPS (Tailscale gives you this free). Plain HTTP is blocked by the browser and unsafe.");
  }
  const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
  ]);
  const headers: Record<string, string> = {};
  if (server.token) headers.Authorization = `Bearer ${server.token}`;
  for (const line of (server.headers || "").split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const attempt = async (target: URL, hdrs: Record<string, string>) => {
    const transport = new StreamableHTTPClientTransport(target, {
      requestInit: Object.keys(hdrs).length ? { headers: hdrs } : undefined,
    });
    const client = new Client({ name: "starfall-pwa", version: "0.3.0" }, { capabilities: {} }) as unknown as McpClient;
    await client.connect(transport); // initialize handshake + session handling by SDK
    return client;
  };
  const proxyTarget = () => server.proxyUrl
    ? new URL(`${server.proxyUrl.replace(/\/$/, "")}?target=${encodeURIComponent(url.toString())}`)
    : new URL(`/api/mcp?url=${encodeURIComponent(url.toString())}`, window.location.origin);
  // Direct-first for speed; relay retry handles no-CORS servers.
  const proxyFirst = Boolean(server.proxyUrl);
  const routes: { target: URL; label: string }[] = proxyFirst
    ? [{ target: proxyTarget(), label: "via Starfall proxy" }, { target: url, label: "direct" }]
    : [{ target: url, label: "direct" }, { target: proxyTarget(), label: "via Starfall proxy" }];
  let lastErr: unknown = null;
  for (const route of routes) {
    try {
      const client = await attempt(route.target, headers);
      server.route = route.label;
      clients.set(server.id, { client });
      return client;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/401|403|unauthorized/i.test(msg) && route.label === "direct" && !proxyFirst) {
        // Auth error is real, not CORS — but proxy may carry headers better; try it once.
        continue;
      }
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  if (/401|403|unauthorized/i.test(msg)) {
    throw new Error("Server needs auth. Add a bearer token, custom headers, or use OAuth sign-in below.");
  }
  throw new Error("Could not reach this MCP server direct or via Starfall proxy. Check the address, or allow this origin on the server.");

}

export async function disconnectMcp(serverId: string): Promise<void> {
  const entry = clients.get(serverId);
  clients.delete(serverId);
  connecting.delete(serverId);
  try { await entry?.client.close(); } catch { /* already gone */ }
}

/** Dynamic tools/list discovery via the official SDK. */
export async function listMcpTools(server: McpServerConfig): Promise<McpToolInfo[]> {
  const client = await connect(server);
  const listed = await client.listTools();
  return listed.tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>,
    scope: inferScope(tool.name),
    allowed: true,
  }));
}

/** Realtime tool call. Caller must run trust gate + Decision 2 first. */
export async function callMcpTool(
  server: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
): Promise<string> {
  try {
    const client = await connect(server);
    const result = await client.callTool({ name: toolName, arguments: args });
    const content = (result.content ?? []) as { type: string; text?: string }[];
    const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
    if (result.isError) throw new Error(text || "Tool reported an error.");
    return text || "Done.";
  } catch (err) {
    // One reconnect attempt — sessions die, hands should recover quietly.
    await disconnectMcp(server.id);
    const client = await connect(server);
    const result = await client.callTool({ name: toolName, arguments: args });
    const content = (result.content ?? []) as { type: string; text?: string }[];
    const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
    if (result.isError) throw new Error(text || (err instanceof Error ? err.message : "Tool error"));
    return text || "Done.";
  }
}

export const newMcpServer = (preset?: (typeof MCP_PRESETS)[number]): McpServerConfig => ({
  id: Math.random().toString(36).slice(2, 10),
  name: preset?.name ?? "My MCP server",
  url: preset?.url ?? "",
  token: "",
  headers: "",
  proxyUrl: "",
  scopes: ["read", "click"],
  paused: false,
  status: "not-tested",
  tools: [],
  note: preset?.note ?? "Any MCP server over HTTPS. It must allow this site (CORS) and check your pairing token.",
});
