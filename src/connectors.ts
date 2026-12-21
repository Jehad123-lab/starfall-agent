// Unified connectors (Shifat 2026-12-21): Upsy + pods are the only
// defaults, listed with instructions + links. No other preset connectors.
// Anything else is a custom connector the person adds by link.
// Cloud honesty: Upsy runs in the cloud even when the machine is off
// (its own cloud grant, api/upsy-cloud.ts); pods run on their device, so
// they need that machine on. Custom https connectors run from the cloud
// executor too. Pure module — mock-tested in scripts/test-connectors.mjs.

export interface ConnectorCatalogEntry {
  id: "upsy" | "droidpod" | "winpod" | "browserpod";
  name: string;
  helper: string;
  /** "cloud" = runs with machine off; "device" = needs that machine on. */
  cloud: "cloud" | "device";
  instructions: string[];
  links: { label: string; url: string }[];
}

export const DEFAULT_CONNECTORS: ConnectorCatalogEntry[] = [
  {
    id: "upsy",
    name: "Upsy",
    helper: "Your apps and memory. Runs in the cloud, even when your machine is off.",
    cloud: "cloud",
    instructions: [
      "Tap Connect Upsy once — sign in, or paste an Upsy API key.",
      "Starfall then keeps running in the cloud, even when your machine is off.",
      "Your phone, mail, calendar and other Upsy apps work from anywhere.",
    ],
    links: [
      { label: "Upsy", url: "https://upsy.ai" },
      { label: "Upsy API guide", url: "https://upsy.ai/guides/upsy-api" },
    ],
  },
  {
    id: "droidpod",
    name: "DroidPod (phone)",
    helper: "Control your Android phone. Needs the phone on.",
    cloud: "device",
    instructions: [
      "Install DroidPod on your Android phone and turn it on.",
      "Copy its connector link, paste it here, then tap Connect.",
      "Starfall asks before anything risky on your phone.",
    ],
    links: [{ label: "DroidPod on GitHub", url: "https://github.com/HyunSeob/droidpod" }],
  },
  {
    id: "winpod",
    name: "WinPod (computer)",
    helper: "Control your Windows computer. Needs the computer on.",
    cloud: "device",
    instructions: [
      "Install WinPod on your Windows computer and turn it on.",
      "Copy its connector link, paste it here, then tap Connect.",
      "You can pause or revoke it any time, here or in WinPod.",
    ],
    links: [{ label: "WinPod on GitHub", url: "https://github.com/shifatmasud/winpod" }],
  },
  {
    id: "browserpod",
    name: "BrowserPod (browser)",
    helper: "Control your browser. Needs the browser open.",
    cloud: "device",
    instructions: [
      "Install the BrowserPod extension and turn it on.",
      "Copy its connector link, paste it here, then tap Connect.",
      "Starfall asks before sending or deleting anything.",
    ],
    links: [
      { label: "BrowserPod on GitHub", url: "https://github.com/shifatmasud/browserpod" },
      { label: "BrowserPod for Firefox", url: "https://addons.mozilla.org/addon/browserpod/" },
    ],
  },
];

export const POD_PRESETS = DEFAULT_CONNECTORS.slice(1).map((c) => ({
  name: c.name,
  url: "",
  note: c.helper,
}));

/** Legacy preset names from before unification (empty ones are dropped). */
const LEGACY_EMPTY = new Set([
  "Phone", "Computer", "Browser", "Other app",
  "Web automation (builders)", "Files, read-only (builders)",
]);

interface ServerLike { id: string; name: string; url: string; note?: string }

/**
 * One unified list: drop empty legacy presets, ensure each pod preset is
 * listed once, keep Upsy, customs, and anything the person connected.
 * Never deletes a connector that has a link.
 */
export function unifyServers<T extends ServerLike>(
  servers: T[],
  makePreset: (preset: (typeof POD_PRESETS)[number]) => T = (p) =>
    ({ id: `preset-${p.name}`, name: p.name, url: "", note: p.note }) as T,
): T[] {
  const kept = servers.filter((s) => s.url || !LEGACY_EMPTY.has(s.name));
  const names = new Set(kept.map((s) => s.name));
  const missing = POD_PRESETS.filter((p) => !names.has(p.name)).map(makePreset);
  // Pods first (catalog order), then customs in their existing order.
  const podNames = POD_PRESETS.map((p) => p.name);
  const pods = [...kept.filter((s) => podNames.includes(s.name)), ...missing]
    .sort((a, b) => podNames.indexOf(a.name) - podNames.indexOf(b.name));
  const rest = kept.filter((s) => !podNames.includes(s.name));
  return [...pods, ...rest];
}

const LEGACY_TO_CATALOG: Record<string, ConnectorCatalogEntry["id"]> = {
  Phone: "droidpod", Computer: "winpod", Browser: "browserpod",
};

export function catalogForServer(server: { name: string }): ConnectorCatalogEntry | null {
  return DEFAULT_CONNECTORS.find((c) => c.name === server.name)
    ?? DEFAULT_CONNECTORS.find((c) => c.id === LEGACY_TO_CATALOG[server.name])
    ?? null;
}

/** Plain cloud-readiness line for a connector row. */
export function cloudLabel(
  server: { id: string; name: string; url?: string },
  upsyCloudConnected: boolean,
): string {
  if (server.id === "upsy-mcp" || server.name === "Upsy") {
    return upsyCloudConnected
      ? "Runs in the cloud — even when your machine is off."
      : "Turn on cloud in Upsy to run even when your machine is off.";
  }
  const catalog = catalogForServer(server);
  if (catalog?.cloud === "device") return "Needs that machine on.";
  return "Runs in the cloud — even when your machine is off.";
}

/**
 * What may be uploaded to the 24/7 cloud executor. The Upsy OAuth access
 * token lasts 15 minutes and its refresh token is single-use rotating —
 * uploading either would die fast or break the device sign-in. Cloud Upsy
 * uses its own grant (api/upsy-cloud.ts) or a long-lived Upsy API key.
 */
/**
 * ONE Upsy connector (Shifat 2026-12-21: "Why 2 connector?"). Device
 * sign-in and the cloud grant are two halves of the same connector —
 * one pill, one next action, never a second "Upsy for cloud" card.
 * An API key uploads to the cloud executor itself, so it is cloud-on.
 */
export function upsyUnifiedState(
  deviceConnected: boolean,
  cloudConnected: boolean,
  method: "oauth" | "api_key" | null,
): { pill: string; cloudOn: boolean; action: "connect" | "turn-on-cloud" | "none" } {
  const cloudOn = cloudConnected || (deviceConnected && method === "api_key");
  if (deviceConnected && cloudOn) return { pill: "Connected", cloudOn, action: "none" };
  if (deviceConnected) return { pill: "Cloud off", cloudOn, action: "turn-on-cloud" };
  if (cloudOn) return { pill: "Cloud on", cloudOn, action: "connect" };
  return { pill: "Not connected", cloudOn, action: "connect" };
}

export function isCloudUploadable(server: { id: string; url: string; token?: string }): boolean {
  if (!server.url) return false;
  if (server.id === "upsy-mcp") return (server.token ?? "").startsWith("upsy_sk_");
  return true;
}
