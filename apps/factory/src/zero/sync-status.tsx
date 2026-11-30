import type { ErroredQuery, ResultType } from "@rocicorp/zero";
import { createEffect, createSignal, Show } from "solid-js";
import { useZeroConnection } from "#zero-solid";
import { useFactoryReadStatus } from "./reads";

type QueryStatus = {
  completeness(): ResultType;
  error(): ErroredQuery | undefined;
  retry(): void;
};

export function PlanningSyncStatus(props: {
  queries: readonly QueryStatus[];
  readError: string;
  onRetry(): Promise<void>;
}) {
  const connection = useZeroConnection();
  const reads = useFactoryReadStatus();
  const [waited, setWaited] = createSignal(false);
  const [online, setOnline] = createSignal(typeof navigator === "undefined" || navigator.onLine);
  // Some screens hold no shared query, so the connection state alone would stay silent offline.
  createEffect(
    () => undefined,
    () => {
      const update = () => setOnline(navigator.onLine);
      window.addEventListener("online", update);
      window.addEventListener("offline", update);
      return () => {
        window.removeEventListener("online", update);
        window.removeEventListener("offline", update);
      };
    },
  );
  // Automatically heal query/read state whenever Zero returns to connected.
  let wasConnected = false;
  createEffect(
    () => connection.state()?.name,
    (state) => {
      if (state === "connected") {
        if (!wasConnected) {
          wasConnected = true;
          return;
        }
        for (const query of props.queries) {
          if (query.error()) query.retry();
        }
        reads?.retry();
        void props.onRetry().catch(() => {});
      } else if (state && state !== "initializing") {
        wasConnected = true;
      }
    },
  );
  const progress = () => {
    const state = connection.state()?.name;
    if (connection.hiddenTabDisconnect()) return "";
    if (connection.automaticRecovery()) return "Reconnecting to shared updates…";
    if (state === "connecting") return "Connecting to shared updates…";
    if (props.queries.some((query) => query.completeness() === "unknown"))
      return "Loading shared work…";
    return "";
  };
  // Routine startup & brief reconnects stay invisible unless they genuinely stall (>5s).
  createEffect(
    () => progress() !== "",
    (active) => {
      if (!active) {
        setWaited(false);
        return;
      }
      const timer = setTimeout(() => setWaited(true), 5_000);
      return () => clearTimeout(timer);
    },
  );
  const message = () => {
    const state = connection.state()?.name;
    if (state === "needs-auth")
      return "Your session expired. Your drafts are retained. Sign in again to sync shared work.";
    // Background-tab sleep reconnects transparently when the tab regains focus.
    if (connection.hiddenTabDisconnect()) return "";
    if (connection.automaticRecovery()) return waited() ? progress() : "";
    if (state === "error" || state === "closed") return "Shared updates interrupted. Reconnecting…";
    if (state === "disconnected" || !online())
      return "You're offline. Showing cached work until connection returns.";
    if (props.queries.some((query) => query.error()) || reads?.errors().length)
      return "Some shared work is reconnecting. Your drafts are retained.";
    if (props.readError) return "Updates paused. Reconnecting automatically…";
    return waited() ? progress() : "";
  };
  return (
    <Show when={message()}>
      <div
        class="sync-notice"
        role="status"
        aria-label="Shared work sync"
        data-automatic-recovery={connection.automaticRecovery() || undefined}
        data-transient={message() === progress() || undefined}
        data-progress={message() === progress() || undefined}
      >
        <span>{message()}</span>
        <Show when={connection.state()?.name === "needs-auth"}>
          <button type="button" class="quiet-button" onClick={() => location.reload()}>
            Sign in again
          </button>
        </Show>
      </div>
    </Show>
  );
}
