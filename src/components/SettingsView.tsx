import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { animateLayout, animateView } from "framer-motion/dom";
import { flushSync } from "react-dom";
import { useReducedMotion } from "framer-motion";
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
import { McpIcon } from "./McpIcon";
import { loadSecret, maskKey, removeSecret, saveSecret } from "../byok";
import { startOAuth, UPSY_CONNECT_URL } from "../mcp-oauth";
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

export const UPSY_API_KEY_SECRET = "upsy-api-key";
export const UPSY_OAUTH_TOKEN_SECRET = "upsy-oauth-token";

export interface SettingsViewProps {
  /** Initial detail section when navigated via deep link; null = list-first. */
  initialDetail: SettingsDetailId | null;
  themeMode: ShadeThemeMode;
  resolvedTheme: ShadeResolvedTheme;
  onChangeThemeMode: (mode: ShadeThemeMode) => void;
  onCloseSettings: () => void;
  onSelectDetail: (detail: SettingsDetailId | null) => void;
  onUpsyConnectionChange?: (connected: boolean) => void;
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
  summaries,
  renderSectionContent,
}: SettingsViewProps) {
  const reducedMotion = useReducedMotion();
  const [detail, setDetail] = useState<SettingsDetailId | null>(initialDetail);
  const lastRowIdRef = useRef<SettingsDetailId | null>(initialDetail);
  const rowRefs = useRef<Partial<Record<SettingsDetailId, HTMLButtonElement | null>>>({});
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const disclosureScopeRef = useRef<HTMLDivElement | null>(null);

  // Sync external deep-link changes
  useEffect(() => {
    setDetail(initialDetail);
  }, [initialDetail]);

  // Upsy connection state
  const [upsyStatus, setUpsyStatus] = useState<UpsyStatus>("not_connected");
  const [upsyMethod, setUpsyMethod] = useState<UpsyMethod>(null);
  const [maskedSavedKey, setMaskedSavedKey] = useState<string | null>(null);
  const [upsyInfo, setUpsyInfo] = useState<string | null>(null);
  const [upsyError, setUpsyError] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<"oauth" | "test" | "disconnect" | null>(null);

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
    void (async () => {
      const oauthToken = await loadSecret(UPSY_OAUTH_TOKEN_SECRET);
      const apiKey = await loadSecret(UPSY_API_KEY_SECRET);
      if (cancelled) return;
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

  const runViewTransition = useCallback(
    (update: () => void, direction: "forward" | "back") => {
      const supportsVt =
        !reducedMotion &&
        typeof document !== "undefined" &&
        typeof (document as Document & { startViewTransition?: unknown }).startViewTransition ===
          "function";

      if (!supportsVt) {
        update();
        return;
      }
      const dx = direction === "forward" ? 12 : -12;
      // flushSync: async React update inside VT = snapshot mismatch jitter.
      // Fade always paired with blur (3px, weak-phone cheap), matched timing.
      void animateView(() => flushSync(update), { interrupt: "immediate" })
        .old(
          { opacity: [1, 0], filter: ["blur(0px)", "blur(2px)"], transform: ["translateX(0px)", `translateX(${-dx}px)`] },
          { duration: shadeTokens.Time.Subtle[2] / 1000, ease: [0.22, 1, 0.36, 1] },
        )
        .new(
          { opacity: [0, 1], filter: ["blur(2px)", "blur(0px)"], transform: [`translateX(${dx}px)`, "translateX(0px)"] },
          { duration: shadeTokens.Time.Subtle[2] / 1000, ease: [0.22, 1, 0.36, 1] },
        );
    },
    [reducedMotion],
  );

  const openDetail = useCallback(
    (next: SettingsDetailId) => {
      lastRowIdRef.current = next;
      runViewTransition(() => {
        setDetail(next);
        onSelectDetail(next);
      }, "forward");
    },
    [onSelectDetail, runViewTransition],
  );

  const backToList = useCallback(() => {
    runViewTransition(() => {
      setDetail(null);
      onSelectDetail(null);
    }, "back");
  }, [onSelectDetail, runViewTransition]);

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
    const scope = disclosureScopeRef.current;
    if (reducedMotion || !scope) {
      setApiKeyOpen((prev) => !prev);
      return;
    }
    void animateLayout(
      scope,
      () => setApiKeyOpen((prev) => !prev),
      { type: "spring", visualDuration: 0.25, bounce: 0.12 },
    );
  }, [reducedMotion]);

  /* ---- Upsy Actions ---- */

  const handleUpsyOAuth = async () => {
    setUpsyStatus("connecting");
    setLastAction("oauth");
    setUpsyError(null);
    setUpsyInfo("Registering client and preparing PKCE sign-in…");
    try {
      await startOAuth("upsy", UPSY_CONNECT_URL);
    } catch (err: unknown) {
      setUpsyStatus("error");
      setUpsyInfo(null);
      setUpsyError(
        err instanceof Error
          ? err.message
          : "Unable to start Upsy sign-in. You can paste an API key below.",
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
    setUpsyStatus("connecting");
    setUpsyError(null);
    try {
      // Stored encrypted on-device in Starfall's WebCrypto vault (src/byok.ts).
      // Per https://upsy.ai/guides/upsy-api, never expose API keys in public browser bundles.
      await saveSecret(UPSY_API_KEY_SECRET, trimmed);
      await removeSecret(UPSY_OAUTH_TOKEN_SECRET);
      const masked = maskKey(trimmed);
      setApiKeyInput("");
      setShowKey(false);
      setUpsyMethod("api_key");
      setMaskedSavedKey(masked);
      setUpsyStatus("connected");
      setUpsyInfo(
        trimmed.startsWith("upsy_sk_")
          ? "API key saved in encrypted device storage."
          : "API key saved (note: Upsy keys normally begin with upsy_sk_).",
      );
      onUpsyConnectionChange?.(true);
    } catch {
      setUpsyStatus("error");
      setUpsyError("Could not save the API key to on-device storage.");
    }
  };

  const handleTestConnection = useCallback(async () => {
    setUpsyStatus("connecting");
    setLastAction("test");
    setUpsyError(null);
    setUpsyInfo("Testing connection to https://upsy.ai/connect…");
    try {
      const token =
        (await loadSecret(UPSY_OAUTH_TOKEN_SECRET)) ?? (await loadSecret(UPSY_API_KEY_SECRET));
      if (!token) {
        setUpsyStatus("not_connected");
        setUpsyInfo("Sign in with Upsy or save an API key first.");
        return;
      }
      const res = await fetch(UPSY_CONNECT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      if (res.status === 401) {
        throw new Error(
          "Upsy refused the credential (HTTP 401). Check if it expired or was revoked.",
        );
      }
      if (!res.ok) {
        throw new Error(`Connection check failed (HTTP ${res.status}).`);
      }
      setUpsyStatus("connected");
      setUpsyInfo("Verified connection to https://upsy.ai/connect.");
    } catch (err: unknown) {
      setUpsyStatus("error");
      setUpsyInfo(null);
      setUpsyError(
        err instanceof Error
          ? err.message
          : "Could not reach https://upsy.ai/connect (check CORS or proxy).",
      );
    }
  }, []);

  const handleDisconnectUpsy = async () => {
    setUpsyStatus("disconnecting");
    setLastAction("disconnect");
    setUpsyError(null);
    try {
      await removeSecret(UPSY_API_KEY_SECRET);
      await removeSecret(UPSY_OAUTH_TOKEN_SECRET);
      setApiKeyInput("");
      setShowKey(false);
      setMaskedSavedKey(null);
      setUpsyMethod(null);
      setUpsyStatus("not_connected");
      setUpsyInfo("Disconnected from Upsy.");
      onUpsyConnectionChange?.(false);
    } catch {
      setUpsyStatus("error");
      setUpsyError("Could not clear saved Upsy credentials.");
    }
  };

  const handleRetry = () => {
    if (lastAction === "oauth") void handleUpsyOAuth();
    else if (lastAction === "test") void handleTestConnection();
    else if (lastAction === "disconnect") void handleDisconnectUpsy();
    else {
      setUpsyError(null);
      setUpsyStatus(upsyMethod ? "connected" : "not_connected");
    }
  };

  const upsySummary =
    upsyStatus === "connecting"
      ? "Connecting…"
      : upsyStatus === "disconnecting"
        ? "Disconnecting…"
        : upsyStatus === "connected"
          ? maskedSavedKey
            ? `Connected · ${maskedSavedKey}`
            : "Connected · OAuth"
          : upsyStatus === "error"
            ? "Needs attention"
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
        <Button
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
        <div className="settings-groups" data-layout="position">
          <section className="settings-group" aria-labelledby="sg-connections">
            <h3 id="sg-connections" className="settings-group-heading">Connections</h3>
            <ul className="settings-row-list">
              <li className="settings-row-item">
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
                      <span className="settings-row-helper">OAuth sign-in or API key for your apps.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{upsySummary}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
              <li className="settings-row-item">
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
                      <span className="settings-row-helper">Phone, computer, and custom MCP links.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.connectors}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
            </ul>
          </section>

          <section className="settings-group" aria-labelledby="sg-preferences">
            <h3 id="sg-preferences" className="settings-group-heading">Preferences</h3>
            <ul className="settings-row-list">
              <li className="settings-row-item">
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
                      <span className="settings-row-helper">Light, dark, or match device theme.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{appearanceSummary}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
              <li className="settings-row-item">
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
                      <span className="settings-row-helper">Saved facts and cloud sync controls.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.memory}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
              <li className="settings-row-item">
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
                      <span className="settings-row-helper">Recurring tasks and quiet hours.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.schedules}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
            </ul>
          </section>

          <section className="settings-group" aria-labelledby="sg-account">
            <h3 id="sg-account" className="settings-group-heading">Account & App</h3>
            <ul className="settings-row-list">
              <li className="settings-row-item">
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
                      <span className="settings-row-helper">Gemini key for voice and reasoning.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.key}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
              <li className="settings-row-item">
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
                      <span className="settings-row-helper">GitHub profile and backup status.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.account}</span>
                    <CaretRight size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
              <li className="settings-row-item">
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
              </li>
              {summaries.showInstall && (
                <li className="settings-row-item">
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
                </li>
              )}
            </ul>
          </section>
        </div>
      ) : detail === "upsy" ? (
        <div className="settings-detail-stack" ref={disclosureScopeRef}>
          <section className="settings-card">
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
              Endpoint: <span className="mono">{UPSY_CONNECT_URL}</span>
            </p>
            {upsyInfo && (
              <div className="settings-notice is-success" role="status" aria-live="polite">
                {upsyInfo}
              </div>
            )}
            {upsyError && (
              <div className="settings-notice is-error" role="alert">
                <p>{upsyError}</p>
                <Button
                  type="button"
                  variant="secondary"
                  size="M"
                  customRadius={shadeTokens.Radius.L}
                  onClick={handleRetry}
                >
                  Retry
                </Button>
              </div>
            )}
            {upsyStatus === "connected" && (
              <div className="settings-card-actions">
                <Button
                  type="button"
                  variant="secondary"
                  size="M"
                  customRadius={shadeTokens.Radius.L}
                  onClick={() => void handleTestConnection()}
                >
                  Test connection
                </Button>
                <Button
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
          </section>

          <section className="settings-card">
            <h3 className="settings-card-title">Sign in with Upsy</h3>
            <p className="settings-card-helper">
              Recommended. Uses OAuth 2.1 with PKCE (S256) and dynamic client registration for{" "}
              <a
                href={UPSY_CONNECT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="settings-link"
              >
                {UPSY_CONNECT_URL}
              </a>
              .
            </p>
            <Button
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
          </section>

          <section className="settings-card settings-disclosure" data-layout="position">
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
                  Paste an Upsy API key (starts with upsy_sk_).
                </span>
              </span>
              <CaretDown
                size={16}
                aria-hidden="true"
                className={`settings-chevron ${apiKeyOpen ? "is-open" : ""}`}
              />
            </button>

            {apiKeyOpen && (
              <form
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
                  <Button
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
                  Stored encrypted on-device and masked after saving. Never logged or echoed.
                </p>
                {keyValidationError && (
                  <div id={apiKeyErrId} className="settings-notice is-error" role="alert">
                    {keyValidationError}
                  </div>
                )}
                <div className="settings-card-actions">
                  <Button
                    type="submit"
                    variant="primary"
                    size="M"
                    customRadius={shadeTokens.Radius.L}
                    disabled={upsyStatus === "connecting" || upsyStatus === "disconnecting"}
                  >
                    Save key
                  </Button>
                </div>
              </form>
            )}
          </section>
        </div>
      ) : detail === "appearance" ? (
        <div className="settings-detail-stack">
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
        </div>
      ) : (
        <div className="settings-detail-stack">{renderSectionContent(detail)}</div>
      )}
    </div>
  );
}
