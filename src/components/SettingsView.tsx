import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { Brain } from "@phosphor-icons/react/dist/csr/Brain";
import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { ClockCounterClockwise } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { Eye } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlash } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { GearSix } from "@phosphor-icons/react/dist/csr/GearSix";
import { Key } from "@phosphor-icons/react/dist/csr/Key";
import { Link as LinkIcon } from "@phosphor-icons/react/dist/csr/Link";
import { SunDim } from "@phosphor-icons/react/dist/csr/SunDim";
import { UserCircle } from "@phosphor-icons/react/dist/csr/UserCircle";
import { Button } from "./core/Button";
import { gentleSpring, accordionOpenTransition, accordionCloseTransition } from "../motion";
import { McpIcon } from "./McpIcon";
import { loadSecret, maskKey, removeSecret, saveSecret } from "../byok";
import { clearOAuthTokens, refreshOAuthToken, startOAuth, UPSY_CONNECT_URL } from "../mcp-oauth";
import {
  shadeTokens,
  type ShadeResolvedTheme,
  type ShadeThemeMode,
} from "../theme";

export type SettingsDetailId =
  | "upsy"
  | "connectors"
  | "appearance"
  | "memory"
  | "schedules"
  | "key"
  | "account"
  | "activity"
  | "install";

type UpsyStatus = "not_connected" | "connecting" | "connected" | "error" | "disconnecting";
type UpsyMethod = "oauth" | "api_key" | null;


import { UPSY_API_KEY_SECRET, UPSY_OAUTH_TOKEN_SECRET } from "../upsy-secrets";
import type { ToastNotice, ToastTone } from "../toasts";
export interface SettingsViewProps {
  /** Initial detail section when navigated via deep link; null = list-first. */
  initialDetail: SettingsDetailId | null;
  themeMode: ShadeThemeMode;
  resolvedTheme: ShadeResolvedTheme;
  onChangeThemeMode: (mode: ShadeThemeMode) => void;
  onCloseSettings: () => void;
  onSelectDetail: (detail: SettingsDetailId | null) => void;
  onUpsyConnectionChange?: (connected: boolean) => void;
  /** Status outcomes join App's stacked bottom-center popups. */
  onNotify?: (notice: ToastNotice, record?: boolean) => void;
  /** App already knows a credential is saved; never flash Not connected. */
  upsyCredentialSaved?: boolean;
  /** Live connector status from App; wins over credential-presence guesses. */
  upsyServerStatus?: "not-tested" | "connecting" | "connected" | "unreachable" | "needs-https";
  summaries: {
    connectors: string;
    memory: string;
    schedules: string;
    key: string;
    account: string;
    activity: string;
    showInstall: boolean;
  };
  renderSectionContent: (
    section: Exclude<SettingsDetailId, "upsy" | "appearance">,
  ) => React.ReactNode;
}

const DETAIL_TITLES: Record<SettingsDetailId, string> = {
  upsy: "Upsy",
  connectors: "Connectors",
  appearance: "Appearance",
  memory: "Memory",
  schedules: "Schedules",
  key: "AI key",
  account: "Account",
  activity: "Activity",
  install: "Install",
};

/**
 * ChatGPT-style list-first Settings for Starfall:
 * - Grouped, scannable rows first (one primary action per row, >= 48px touch targets).
 * - Tapping a row drills into its detail via Motion animateView (reduced-motion safe).
 * - Dedicated Upsy detail with OAuth 2.1 + PKCE + Dynamic Registration AND Paste API key.
 * - Uses Shade-DS Button clone and getBorder1px CSS vars exclusively (zero plain CSS borders).
 */
export function SettingsView({
  initialDetail,
  themeMode,
  resolvedTheme,
  onChangeThemeMode,
  onCloseSettings,
  onSelectDetail,
  onUpsyConnectionChange,
  onNotify,
  upsyCredentialSaved = false,
  upsyServerStatus,
  summaries,
  renderSectionContent,
}: SettingsViewProps) {
  const reducedMotion = useReducedMotion();
  // Detail is controlled by the route (initialDetail prop). App owns the ONE
  // animateView for every route change; a second animateView here used to
  // interrupt/skip the first, so drill-in transitions rendered instant.
  const detail = initialDetail;
  const lastRowIdRef = useRef<SettingsDetailId | null>(initialDetail);
  const rowRefs = useRef<Partial<Record<SettingsDetailId, HTMLButtonElement | null>>>({});
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const disclosureScopeRef = useRef<HTMLDivElement | null>(null);

  // Upsy connection state
  const [upsyStatus, setUpsyStatus] = useState<UpsyStatus>(upsyCredentialSaved ? "connecting" : "not_connected");
  const [upsyMethod, setUpsyMethod] = useState<UpsyMethod>(null);
  const [maskedSavedKey, setMaskedSavedKey] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<"oauth" | "test" | "disconnect" | null>(null);
  const [upsyCloudConnected, setUpsyCloudConnected] = useState(false);
  useEffect(() => {
    if (detail !== "upsy") return;
    void fetch("/api/upsy-cloud?action=status", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { connected?: boolean } | null) => setUpsyCloudConnected(Boolean(d?.connected)))
      .catch(() => undefined);
  }, [detail]);
  const upsyActionGenerationRef = useRef(0);
  const notifyUpsy = useCallback((
    text: string,
    tone: ToastTone,
    opts: { record?: boolean; actionLabel?: string; onAction?: () => void } = {},
  ) => {
    onNotify?.(
      { key: "upsy-status", text, tone, actionLabel: opts.actionLabel, onAction: opts.onAction },
      opts.record ?? true,
    );
  }, [onNotify]);

  // Paste-API-key disclosure & form state
  const [apiKeyOpen, setApiKeyOpen] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [keyValidationError, setKeyValidationError] = useState<string | null>(null);

  const apiKeyPanelId = useId();
  const apiKeyInputId = useId();
  const apiKeyHelpId = useId();
  const apiKeyErrId = useId();

  // Hydrate saved Upsy credentials from Starfall's encrypted on-device vault (src/byok.ts)
  useEffect(() => {
    let cancelled = false;
    const generation = upsyActionGenerationRef.current;
    void (async () => {
      const oauthToken = await loadSecret(UPSY_OAUTH_TOKEN_SECRET);
      const apiKey = await loadSecret(UPSY_API_KEY_SECRET);
      // A save/sign-in that finished while hydration was reading is newer;
      // stale hydration must not flip Connected back to Not connected.
      if (cancelled || generation !== upsyActionGenerationRef.current) return;
      if (oauthToken) {
        setUpsyStatus("connected");
        setUpsyMethod("oauth");
        setMaskedSavedKey(null);
        onUpsyConnectionChange?.(true);
      } else if (apiKey) {
        setUpsyStatus("connected");
        setUpsyMethod("api_key");
        setMaskedSavedKey(maskKey(apiKey));
        onUpsyConnectionChange?.(true);
      } else {
        setUpsyStatus("not_connected");
        setUpsyMethod(null);
        setMaskedSavedKey(null);
        onUpsyConnectionChange?.(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onUpsyConnectionChange]);

  const openDetail = useCallback(
    (next: SettingsDetailId) => {
      lastRowIdRef.current = next;
      onSelectDetail(next);
    },
    [onSelectDetail],
  );

  const backToList = useCallback(() => {
    onSelectDetail(null);
  }, [onSelectDetail]);

  useEffect(() => {
    if (detail !== null) {
      headingRef.current?.focus({ preventScroll: true });
    } else if (lastRowIdRef.current) {
      rowRefs.current[lastRowIdRef.current]?.focus({ preventScroll: true });
    }
  }, [detail]);

  useEffect(() => {
    if (detail === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        backToList();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detail, backToList]);

  const toggleApiKeyDisclosure = useCallback(() => {
    setApiKeyOpen((prev) => !prev);
  }, []);

  /* ---- Upsy Actions ---- */

  const handleUpsyOAuth = async () => {
    upsyActionGenerationRef.current++;
    setUpsyStatus("connecting");
    setLastAction("oauth");
    notifyUpsy("Preparing Upsy sign-in…", "neutral", { record: false });
    try {
      await startOAuth("upsy", UPSY_CONNECT_URL);
    } catch (err: unknown) {
      setUpsyStatus("error");
      notifyUpsy(
        err instanceof Error
          ? err.message
          : "Unable to start Upsy sign-in. You can paste an API key below.",
        "error",
        { actionLabel: "Retry", onAction: () => void handleUpsyOAuth() },
      );
    }
  };

  const handleSaveApiKey = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setKeyValidationError("Paste an Upsy API key before saving.");
      return;
    }
    setKeyValidationError(null);
    upsyActionGenerationRef.current++;
    setUpsyStatus("connecting");
    try {
      // Stored encrypted on-device in Starfall's WebCrypto vault (src/byok.ts).
      // Per https://upsy.ai/guides/upsy-api, never expose API keys in public browser bundles.
      await saveSecret(UPSY_API_KEY_SECRET, trimmed);
      await removeSecret(UPSY_OAUTH_TOKEN_SECRET);
      await clearOAuthTokens("upsy");
      const masked = maskKey(trimmed);
      setApiKeyInput("");
      setShowKey(false);
      setUpsyMethod("api_key");
      setMaskedSavedKey(masked);
      setUpsyStatus("connected");
      notifyUpsy(
        trimmed.startsWith("upsy_sk_")
          ? "API key saved in encrypted device storage."
          : "API key saved (note: Upsy keys normally begin with upsy_sk_).",
        "success",
      );
      onUpsyConnectionChange?.(true);
    } catch {
      setUpsyStatus("error");
      notifyUpsy("Could not save the API key to on-device storage.", "error");
    }
  };

  const handleTestConnection = useCallback(async () => {
    upsyActionGenerationRef.current++;
    setUpsyStatus("connecting");
    setLastAction("test");
    notifyUpsy("Testing Upsy connection…", "neutral", { record: false });
    try {
      let token =
        (await loadSecret(UPSY_OAUTH_TOKEN_SECRET)) ?? (await loadSecret(UPSY_API_KEY_SECRET));
      if (!token) {
        setUpsyStatus("not_connected");
        notifyUpsy("Sign in with Upsy or save an API key first.", "warning");
        return;
      }
      // Through the same-origin relay: Upsy sends no CORS headers, so a
      // direct browser fetch always failed even with a good credential.
      const probe = (bearer: string) => fetch(
        `/api/mcp?url=${encodeURIComponent(UPSY_CONNECT_URL)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            Authorization: `Bearer ${bearer}`,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        },
      );
      let res = await probe(token);
      if (res.status === 401 || res.status === 403) {
        // Access tokens last 15 minutes: refresh once, then probe again.
        const fresh = await refreshOAuthToken("upsy").catch(() => null);
        if (fresh) {
          token = fresh;
          await saveSecret(UPSY_OAUTH_TOKEN_SECRET, fresh);
          res = await probe(fresh);
        }
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          "Sign-in expired. Tap Sign in with Upsy once — after that it stays connected by itself.",
        );
      }
      if (!res.ok) {
        throw new Error(`Connection check failed (HTTP ${res.status}).`);
      }
      setUpsyStatus("connected");
      notifyUpsy("Upsy connection verified.", "success");
    } catch (err: unknown) {
      setUpsyStatus("error");
      notifyUpsy(
        err instanceof Error ? err.message : "Could not reach Upsy. Try again in a moment.",
        "error",
        { actionLabel: "Retry", onAction: () => void handleTestConnection() },
      );
    }
  }, [notifyUpsy]);

  const handleDisconnectUpsy = async () => {
    upsyActionGenerationRef.current++;
    setUpsyStatus("disconnecting");
    setLastAction("disconnect");
    try {
      await removeSecret(UPSY_API_KEY_SECRET);
      await removeSecret(UPSY_OAUTH_TOKEN_SECRET);
      await clearOAuthTokens("upsy");
      setApiKeyInput("");
      setShowKey(false);
      setMaskedSavedKey(null);
      setUpsyMethod(null);
      setUpsyStatus("not_connected");
      notifyUpsy("Disconnected from Upsy.", "neutral");
      onUpsyConnectionChange?.(false);
    } catch {
      setUpsyStatus("error");
      notifyUpsy("Could not clear saved Upsy credentials.", "error", {
        actionLabel: "Retry", onAction: () => void handleDisconnectUpsy(),
      });
    }
  };

  const upsySummary =
    upsyServerStatus === "unreachable" || upsyServerStatus === "needs-https"
      ? "Can't reach"
      : upsyServerStatus === "connected"
        ? "Connected"
        : upsyStatus === "connecting"
      ? "Connecting…"
      : upsyStatus === "disconnecting"
        ? "Disconnecting…"
        : upsyStatus === "connected"
          ? maskedSavedKey
            ? `Connected · ${maskedSavedKey}`
            : "Connected · OAuth"
          : upsyStatus === "error"
            ? "Needs attention"
            : upsyCredentialSaved
              ? "Connecting…"
              : "Not connected";

  const appearanceSummary =
    themeMode === "system"
      ? `System (${resolvedTheme === "light" ? "Light" : "Dark"})`
      : themeMode === "light"
        ? "Light"
        : "Dark";

  return (
    <div className="settings-page settings-list-first" aria-labelledby="settings-title">
      <div className="settings-header">
        <Button transition={gentleSpring} 
          type="button"
          variant="tertiary"
          size="M"
          customRadius="full"
          className="settings-back"
          onClick={detail === null ? onCloseSettings : backToList}
          aria-label={detail === null ? "Back to Starfall" : "Back to Settings list"}
        >
          <ArrowLeft size={20} weight="regular" aria-hidden="true" />
        </Button>
        <h2
          id="settings-title"
          ref={headingRef}
          className="settings-title"
          tabIndex={-1}
        >
          {detail === null && (
            <GearSix className="settings-title-icon" size={22} weight="regular" aria-hidden="true" />
          )}
          <span>{detail === null ? "Settings" : DETAIL_TITLES[detail]}</span>
        </h2>
      </div>

      {detail === null ? (
        <motion.div key="list" layout="position" className="settings-groups settings-scroll" data-layout="position">
          <motion.section layout="position" className="settings-group" aria-labelledby="sg-connections">
            <h3 id="sg-connections" className="settings-group-heading">Connections</h3>
            <ul className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.upsy = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("upsy")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><LinkIcon size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Upsy</span>
                      <span className="settings-row-helper">Sign in or paste a key.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{upsySummary}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.connectors = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("connectors")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><McpIcon size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Other connectors</span>
                      <span className="settings-row-helper">Phone, computer, custom links.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.connectors}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
            </ul>
          </motion.section>

          <motion.section layout="position" className="settings-group" aria-labelledby="sg-preferences">
            <h3 id="sg-preferences" className="settings-group-heading">Preferences</h3>
            <ul className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.appearance = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("appearance")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><SunDim size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Appearance</span>
                      <span className="settings-row-helper">Light, dark, or system.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{appearanceSummary}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.memory = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("memory")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><Brain size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Memory</span>
                      <span className="settings-row-helper">Saved facts.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.memory}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.schedules = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("schedules")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><Clock size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Schedules</span>
                      <span className="settings-row-helper">Recurring tasks.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.schedules}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
            </ul>
          </motion.section>

          <motion.section layout="position" className="settings-group" aria-labelledby="sg-account">
            <h3 id="sg-account" className="settings-group-heading">Account & App</h3>
            <ul className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.key = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("key")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><Key size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">AI key</span>
                      <span className="settings-row-helper">Gemini voice key.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.key}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.account = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("account")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><UserCircle size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Account</span>
                      <span className="settings-row-helper">Profile and backup.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.account}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <button
                  ref={(el) => { rowRefs.current.activity = el; }}
                  type="button"
                  className="settings-row-btn"
                  onClick={() => openDetail("activity")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><ClockCounterClockwise size={18} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Activity</span>
                      <span className="settings-row-helper">Recent actions and connection log.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.activity}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </motion.li>
              {summaries.showInstall && (
                <motion.li layout="position" className="settings-row-item">
                  <button
                    ref={(el) => { rowRefs.current.install = el; }}
                    type="button"
                    className="settings-row-btn"
                    onClick={() => openDetail("install")}
                  >
                    <span className="settings-row-lead">
                      <span className="settings-row-icon"><DownloadSimple size={18} aria-hidden="true" /></span>
                      <span className="settings-row-text">
                        <span className="settings-row-label">Install app</span>
                        <span className="settings-row-helper">Add Starfall to your home screen.</span>
                      </span>
                    </span>
                    <span className="settings-row-trail">
                      <CaretRight size={16} aria-hidden="true" />
                    </span>
                  </button>
                </motion.li>
              )}
            </ul>
          </motion.section>
        </motion.div>
      ) : detail === "upsy" ? (
        <motion.div key={detail} layout="position" className="settings-detail-stack settings-scroll" ref={disclosureScopeRef}>
          <motion.section layout="position" className="settings-card">
            <div className="settings-card-head">
              <h3 className="settings-card-title">Status</h3>
              <span
                className={`settings-status-pill is-${upsyStatus}`}
                role="status"
                aria-live="polite"
              >
                {upsySummary}
              </span>
            </div>
            <p className="settings-card-helper">
              Connect Upsy so Starfall can use your apps and memory.
            </p>
            {upsyStatus === "connected" && (
              <div className="settings-card-actions">
                <Button transition={gentleSpring} 
                  type="button"
                  variant="secondary"
                  size="M"
                  customRadius={shadeTokens.Radius.L}
                  onClick={() => void handleTestConnection()}
                >
                  Test connection
                </Button>
                <Button transition={gentleSpring} 
                  type="button"
                  variant="destructive"
                  size="M"
                  customRadius={shadeTokens.Radius.L}
                  onClick={() => void handleDisconnectUpsy()}
                >
                  Disconnect
                </Button>
              </div>
            )}
          </motion.section>

          <motion.section layout="position" className="settings-card">
            <p className="settings-card-helper">
              Recommended. Sign in securely — no key to copy.
            </p>
            <Button transition={gentleSpring} 
              type="button"
              variant="primary"
              size="M"
              customRadius={shadeTokens.Radius.L}
              style={{ width: "100%" }}
              disabled={upsyStatus === "connecting" || upsyStatus === "disconnecting"}
              onClick={() => void handleUpsyOAuth()}
            >
              <LinkIcon size={16} aria-hidden="true" />
              <span>
                {upsyStatus === "connecting" && lastAction === "oauth"
                  ? "Starting sign-in…"
                  : "Sign in with Upsy"}
              </span>
            </Button>
          </motion.section>

          <motion.section layout="position" className="settings-card">
            <div className="settings-card-head">
              <h3 className="settings-card-title">Upsy for cloud</h3>
              <span className={`settings-status-pill ${upsyCloudConnected ? "is-connected" : ""}`} role="status">
                {upsyCloudConnected ? "Cloud on" : "Cloud off"}
              </span>
            </div>
            <p className="settings-card-helper">
              {upsyCloudConnected
                ? "Starfall runs in the cloud through Upsy, even when your machine is off."
                : "Connect once and Starfall runs in the cloud through Upsy, even when your machine is off. Needs GitHub sign-in under Account."}
            </p>
            <div className="settings-card-actions">
              {upsyCloudConnected ? (
                <Button transition={gentleSpring}
                  type="button"
                  variant="destructive"
                  size="M"
                  customRadius={shadeTokens.Radius.L}
                  onClick={() => void fetch("/api/upsy-cloud?action=disconnect", { method: "POST", credentials: "same-origin" })
                    .then(() => setUpsyCloudConnected(false))
                    .catch(() => undefined)}
                >
                  Disconnect cloud
                </Button>
              ) : (
                <Button transition={gentleSpring}
                  type="button"
                  variant="primary"
                  size="M"
                  customRadius={shadeTokens.Radius.L}
                  style={{ width: "100%" }}
                  onClick={() => { window.location.href = "/api/upsy-cloud?action=start"; }}
                >
                  <span>Connect Upsy for cloud</span>
                </Button>
              )}
            </div>
          </motion.section>

          <motion.section layout="position" className="settings-card settings-disclosure" data-layout="position">
            <button
              type="button"
              className="settings-disclosure-trigger"
              aria-expanded={apiKeyOpen}
              aria-controls={apiKeyPanelId}
              onClick={toggleApiKeyDisclosure}
            >
              <span className="settings-row-text">
                <span className="settings-row-label">Use an API key instead</span>
                <span className="settings-row-helper">
                  Paste your Upsy key.
                </span>
              </span>
              <CaretDown
                size={16}
                aria-hidden="true"
                className={`settings-chevron ${apiKeyOpen ? "is-open" : ""}`}
              />
            </button>

            <AnimatePresence initial={false}>
            {apiKeyOpen && (
              <motion.form
                initial={reducedMotion ? false : { height: 0 }}
                animate={{ height: "auto", transition: accordionOpenTransition }}
                exit={{ height: 0, transition: accordionCloseTransition }}
                transition={reducedMotion ? { duration: 0 } : undefined}
                style={{ overflow: "hidden" }}
                id={apiKeyPanelId}
                className="settings-disclosure-body"
                onSubmit={(e) => void handleSaveApiKey(e)}
                noValidate
              >
                <label htmlFor={apiKeyInputId} className="settings-field-label">
                  Upsy API key
                </label>
                <div className="settings-input-row">
                  <input
                    id={apiKeyInputId}
                    type={showKey ? "text" : "password"}
                    className="settings-input"
                    value={apiKeyInput}
                    onChange={(e) => {
                      setApiKeyInput(e.target.value);
                      if (keyValidationError) setKeyValidationError(null);
                    }}
                    placeholder="upsy_sk_…"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={Boolean(keyValidationError)}
                    aria-describedby={
                      keyValidationError ? `${apiKeyHelpId} ${apiKeyErrId}` : apiKeyHelpId
                    }
                  />
                  <Button transition={gentleSpring} 
                    type="button"
                    variant="secondary"
                    size="M"
                    customRadius={shadeTokens.Radius.L}
                    aria-pressed={showKey}
                    aria-label={showKey ? "Hide API key" : "Show API key"}
                    onClick={() => setShowKey((prev) => !prev)}
                  >
                    {showKey ? <EyeSlash size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    <span>{showKey ? "Hide" : "Show"}</span>
                  </Button>
                </div>
                <p id={apiKeyHelpId} className="settings-card-helper">
                  Saved safely on this device.
                </p>
                {keyValidationError && (
                  <div id={apiKeyErrId} className="settings-notice is-error" role="alert">
                    {keyValidationError}
                  </div>
                )}
                <div className="settings-card-actions">
                  <Button transition={gentleSpring} 
                    type="submit"
                    variant="primary"
                    size="M"
                    customRadius={shadeTokens.Radius.L}
                    disabled={upsyStatus === "connecting" || upsyStatus === "disconnecting"}
                  >
                    Save key
                  </Button>
                </div>
              </motion.form>
            )}
            </AnimatePresence>
          </motion.section>
        </motion.div>
      ) : detail === "appearance" ? (
        <motion.div key={detail} layout="position" className="settings-detail-stack settings-scroll">
          <fieldset className="settings-group">
            <legend className="settings-group-heading">Theme</legend>
            <div className="settings-row-list">
              {(
                [
                  { value: "system", label: "System", helper: "Match your device light or dark mode." },
                  { value: "light", label: "Light", helper: "Shade-DS light palette." },
                  { value: "dark", label: "Dark", helper: "Shade-DS dark palette." },
                ] as const
              ).map((opt) => (
                <label key={opt.value} className="settings-row-item settings-choice-row">
                  <span className="settings-row-text">
                    <span className="settings-row-label">{opt.label}</span>
                    <span className="settings-row-helper">{opt.helper}</span>
                  </span>
                  <input
                    type="radio"
                    name="shade-theme-mode"
                    className="settings-radio"
                    checked={themeMode === opt.value}
                    onChange={() => onChangeThemeMode(opt.value)}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </motion.div>
      ) : (
        <motion.div key={detail} layout="position" className="settings-detail-stack settings-scroll">{renderSectionContent(detail)}</motion.div>
      )}
    </div>
  );
}
