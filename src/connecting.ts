// Connection deadlines + single-flight. A connector or AI session must
// never sit on "Connecting…" forever: every route gets a short deadline,
// duplicate taps share one attempt, and auth failures are recognised by
// HTTP code (the MCP SDK puts 401 in error.code, not in the message).

export class TimeoutError extends Error {
  constructor(label: string) {
    super(`${label} took too long`);
    this.name = "TimeoutError";
  }
}

export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  onTimeout?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      try { onTimeout?.(); } catch { /* already gone */ }
      reject(new TimeoutError(label));
    }, ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

/** Concurrent callers with the same key share one in-flight attempt. */
export function singleFlight<T>(
  inFlight: Map<string, Promise<T>>,
  key: string,
  start: () => Promise<T>,
): Promise<T> {
  const existing = inFlight.get(key);
  if (existing) return existing;
  const promise = start().finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

export function isAuthError(err: unknown): boolean {
  const e = err as { code?: unknown; status?: unknown; message?: unknown } | null;
  if (e && (e.code === 401 || e.code === 403 || e.status === 401 || e.status === 403)) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /\b401\b|\b403\b|unauthorized|invalid_token|no authorization/i.test(msg);
}

export type McpRoute = "direct" | "proxy";

/**
 * Route order: localhost can only be direct (the cloud relay cannot reach
 * it). Everything else goes through the same-origin relay first — most MCP
 * servers send no CORS headers (Upsy included), so direct-first just burns
 * a doomed preflight on weak phones. Direct stays as the second route.
 */
export function mcpRouteOrder(isLocalhost: boolean): McpRoute[] {
  return isLocalhost ? ["direct"] : ["proxy", "direct"];
}

/** Headers for the relay route: custom headers ride prefixed, relay unwraps. */
export function proxyHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (lower === "authorization" || lower === "content-type") out[name] = value;
    else out[`x-starfall-h-${lower}`] = value;
  }
  return out;
}

/** fetch with a hard deadline (AbortSignal.timeout is too new for weak phones). */
export async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  ms: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
