import { Component, type ErrorInfo, type ReactNode } from "react";
import {
  isChunkLoadError,
  plainErrorMessage,
  safeStorageGet,
  safeStorageSet,
  shouldAutoReload,
} from "../edge";
import { Button } from "./core/Button";

const RELOAD_KEY = "starfall.chunk-reloaded-at";

interface State { error: Error | null }

/**
 * Last-resort calm screen: a render crash must never leave a blank
 * page on a weak phone. A stale-deploy chunk failure reloads once
 * by itself (guarded, never a loop); anything else offers one
 * plain Reload. Raw errors never reach the person.
 */
export default class ErrorBoundary extends Component<
  { children: ReactNode },
  State
> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    if (!isChunkLoadError(error)) return;
    const last = Number(safeStorageGet(window.sessionStorage, RELOAD_KEY));
    if (!shouldAutoReload(Number.isFinite(last) && last ? last : null, Date.now())) return;
    safeStorageSet(window.sessionStorage, RELOAD_KEY, String(Date.now()));
    window.location.reload();
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <main className="crash-screen" role="alert">
        <h1>Starfall hit a problem</h1>
        <p>{plainErrorMessage(this.state.error)}</p>
        <Button
          variant="primary"
          onClick={() => window.location.reload()}
          autoFocus
        >
          Reload Starfall
        </Button>
      </main>
    );
  }
}
