import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { workspacePresence } from "#interface-domain/workspace-presence";
import { plainErrorMessage } from "./command-error";
import {
  appProcessCause,
  appResponseNotice,
  boundedCause,
  previewStatus,
  restoreUnknownDetail,
  restoreUnknownHeadline,
} from "./preview-status";
import { PreviewReview } from "./review/preview";
import type { AppPreview, RuntimeAttempt } from "./runtime/contracts";
import { appRuntimeOrigin } from "./runtime-origins";
import {
  retryableMainPreview,
  runtimeReconnecting,
  runtimeWorkspaceURL,
} from "./runtime-workspace-state";
import { createWaitElapsed, waitLabel } from "./wait-elapsed";
import type { WorkspaceTab } from "./workspace-tabs";

const plainFailure = (failure: string | undefined) =>
  failure === undefined ? undefined : plainErrorMessage(failure);

export function RuntimeWorkspaceTabs(props: {
  projectID: string;
  tabs: readonly WorkspaceTab[];
  activeTabID: string | undefined;
  attempts: readonly RuntimeAttempt[];
  previews: readonly AppPreview[];
  pending: boolean;
  userID: string;
  canDevelop: boolean;
  onOpenTicket?(changeID: string): void;
  onRetryMainPreview?: ((tab: WorkspaceTab) => Promise<void>) | undefined;
}) {
  const runtimeTabs = () => props.tabs.filter((tab) => tab.view === "preview");
  return (
    <For
      each={runtimeTabs()}
      keyed={(tab) => `${props.projectID}:${tab.id}:${tab.attemptID ?? "pending"}`}
      fallback={
        <div class="runtime-workspace-tab">
          <div class="runtime-workspace runtime-workspace-empty" role="status">
            <p>{props.pending ? "Opening preview…" : "No preview is open for this project yet."}</p>
          </div>
        </div>
      }
    >
      {(tab) => {
        const active = () => props.activeTabID === tab().id;
        const attempt = () =>
          props.attempts.find(
            (candidate) =>
              candidate.id === tab().attemptID && candidate.projectId === props.projectID,
          );
        const url = createMemo<string | undefined>((attachedURL) =>
          runtimeWorkspaceURL(
            tab(),
            props.projectID,
            props.attempts,
            attachedURL,
            props.previews,
            active(),
          ),
        );
        const app = () =>
          props.previews.find(
            (preview) =>
              preview.attemptID === tab().attemptID &&
              preview.projectID === props.projectID &&
              preview.channel === tab().appChannel,
          );
        const reconnecting = () => runtimeReconnecting(attempt());
        const waited = createWaitElapsed(() =>
          !url() && !reconnecting() ? (attempt()?.state ?? "pending") : undefined,
        );
        const startingPreview = () =>
          ["create-intended", "starting", "pausing", "paused", "resuming"].includes(
            attempt()?.state ?? "",
          ) && !attempt()?.computeWait;
        const review = createMemo(() => {
          const changeID = attempt()?.changeId;
          if (!changeID) return undefined;
          return {
            projectID: props.projectID,
            changeID,
            userID: props.userID,
            canDevelop: props.canDevelop,
            onOpenTicket: props.onOpenTicket ? () => props.onOpenTicket?.(changeID) : undefined,
          };
        });
        const status = () => {
          if (attempt()?.state === "resuming" && attempt()?.failure) return restoreUnknownHeadline;
          if (reconnecting()) return "Connection interrupted. Reconnecting to the same Workspace…";
          const current = attempt();
          if (current?.state === "cleanup-failed")
            return "Previous preview is still shutting down. Wait a moment before starting a new one.";
          if (current?.runtimeKind === "staging" && current.state === "failed")
            return "Main Preview failed to start.";
          if (current?.computeWait)
            return "Waiting for an available workspace. The preview starts automatically when space is available.";
          if (current && startingPreview())
            return previewStatus({
              attempt: current,
              app: app(),
              waited: waited(),
              phase: "loading",
            }).headline;
          if (current) return workspacePresence({ runtimeState: current.state });
          if (props.pending) return "Opening the Workspace…";
          return "Starting Preview…";
        };
        return (
          <div class="runtime-workspace-tab" hidden={!active()} inert={!active()}>
            <RuntimeWorkspace
              title="Preview"
              attemptID={tab().attemptID}
              appChannel={tab().appChannel}
              url={url()}
              reconnecting={reconnecting()}
              loadingLabel={status()}
              loadingDetail={
                attempt()?.state === "resuming" && attempt()?.failure
                  ? restoreUnknownDetail
                  : startingPreview() && waited() >= 5_000
                    ? `${["starting", "create-intended"].includes(attempt()?.state ?? "") ? "Starting" : "Resuming"} for ${waitLabel(waited())}. Factory opens the Preview as soon as the App answers.`
                    : undefined
              }
              attempt={attempt()}
              app={app()}
              failure={
                reconnecting()
                  ? undefined
                  : attempt()?.state === "resuming" && attempt()?.failure
                    ? boundedCause(attempt()?.failure ?? "")
                    : plainFailure(attempt()?.failure ?? tab().preparationFailure)
              }
              onRetry={
                props.onRetryMainPreview && retryableMainPreview(attempt(), props.projectID)
                  ? () => props.onRetryMainPreview?.(tab()) ?? Promise.resolve()
                  : undefined
              }
              active={active()}
              review={review()}
            />
          </div>
        );
      }}
    </For>
  );
}

export function RuntimeWorkspace(props: {
  title: "Preview";
  attemptID?: string | undefined;
  appChannel?: string | undefined;
  url?: string | undefined;
  loadingLabel: string;
  loadingDetail?: string | undefined;
  attempt?: Pick<RuntimeAttempt, "state" | "failure" | "computeWait"> | undefined;
  app?: AppPreview | undefined;
  failure?: string | null | undefined;
  onRetry?: (() => Promise<void>) | undefined;
  reconnecting?: boolean;
  active?: boolean | undefined;
  review?:
    | {
        projectID?: string | undefined;
        changeID: string;
        userID: string;
        canDevelop: boolean;
        onOpenTicket?: (() => void) | undefined;
      }
    | undefined;
}) {
  const [retrying, setRetrying] = createSignal(false);
  const [retryError, setRetryError] = createSignal("");
  let autoRetries = 0;
  let lastAttemptKey: string | undefined;
  async function retry() {
    if (retrying() || !props.onRetry) return;
    setRetrying(true);
    setRetryError("");
    try {
      await props.onRetry();
    } catch (cause) {
      setRetryError(
        cause instanceof Error
          ? plainErrorMessage(cause.message)
          : "The Main Preview start could not be confirmed.",
      );
    } finally {
      setRetrying(false);
    }
  }
  createEffect(
    () => [props.url, props.attemptID, Boolean(props.onRetry), retrying(), props.active] as const,
    ([url, attemptID, hasRetry, isRetrying, active]) => {
      if (url) {
        autoRetries = 0;
        setRetryError("");
        return;
      }
      if (attemptID !== lastAttemptKey) {
        lastAttemptKey = attemptID;
        autoRetries = 0;
        setRetryError("");
      }
      if (active === false || !hasRetry || isRetrying || autoRetries >= 3) return;
      const delay = [1_500, 4_000, 10_000][autoRetries] ?? 10_000;
      autoRetries++;
      const timer = setTimeout(() => void retry(), delay);
      return () => clearTimeout(timer);
    },
  );
  return (
    <div class="runtime-workspace">
      <Show
        when={props.url}
        fallback={
          <div class="empty-workspace runtime-start-state" role="status">
            <p>{retrying() ? "Starting Main Preview…" : props.loadingLabel}</p>
            <Show when={props.loadingDetail}>{(detail) => <p aria-live="off">{detail()}</p>}</Show>
            <Show when={props.failure}>{(failure) => <p role="note">{failure()}</p>}</Show>
            <Show when={retryError()}>{(error) => <p role="alert">{error()}</p>}</Show>
          </div>
        }
      >
        {(url) => (
          <AttachedRuntimeFrame
            title={props.title}
            attemptID={props.attemptID}
            appChannel={props.appChannel}
            attempt={props.attempt}
            app={props.app}
            url={url()}
            reconnecting={Boolean(props.reconnecting)}
            review={props.review}
            active={props.active}
          />
        )}
      </Show>
    </div>
  );
}

type FrameState =
  | { kind: "loading"; delayed: boolean; reloadGeneration: number }
  | { kind: "loaded"; appStatus?: number | undefined; reloadGeneration: number }
  | { kind: "failed"; retryable: boolean; documentFailed: boolean; reloadGeneration: number };

function AttachedRuntimeFrame(props: {
  title: "Preview";
  attemptID: string | undefined;
  appChannel?: string | undefined;
  attempt?: Pick<RuntimeAttempt, "state" | "failure" | "computeWait"> | undefined;
  app?: AppPreview | undefined;
  url: string;
  reconnecting?: boolean;
  active?: boolean | undefined;
  review?:
    | {
        projectID?: string | undefined;
        changeID: string;
        userID: string;
        canDevelop: boolean;
        onOpenTicket?: (() => void) | undefined;
      }
    | undefined;
}) {
  const [frameState, setFrameState] = createSignal<FrameState>({
    kind: "loading",
    delayed: false,
    reloadGeneration: 0,
  });
  const isDelayed = () => {
    const current = frameState();
    return current.kind === "loading" && current.delayed;
  };
  const isRetryable = () => {
    const current = frameState();
    return current.kind === "failed" && current.retryable;
  };
  const appStatus = () => {
    const current = frameState();
    return current.kind === "loaded" ? current.appStatus : undefined;
  };
  const waited = createWaitElapsed(() => {
    const current = frameState();
    return current.kind === "loaded" ? undefined : `${props.url}:${current.reloadGeneration}`;
  });
  const status = () => {
    const current = frameState();
    return previewStatus({
      attempt: props.attempt,
      app: props.app,
      waited:
        current.kind === "loading" && current.delayed
          ? Math.max(waited(), 30_000)
          : Math.min(waited(), 29_999),
      phase: current.kind === "failed" ? "failed" : "loading",
      unreachable: current.kind === "failed" && current.retryable,
    });
  };
  let attached = false;
  let retryDelay = 1000;
  let frame: HTMLIFrameElement | undefined;
  const activePreviewID = () => (props.active !== false ? props.attemptID : undefined);
  function usePreview(attemptID: string | undefined) {
    if (!attemptID) return;
    frame?.contentWindow?.postMessage(
      { type: "factory-runtime-use" },
      appRuntimeOrigin(location.origin, attemptID, props.appChannel ?? "app"),
    );
  }
  createEffect(activePreviewID, usePreview);
  createEffect(
    () => props.url,
    () => {
      attached = false;
      retryDelay = 1000;
      setFrameState((previous) => ({
        kind: "loading",
        delayed: false,
        reloadGeneration: previous.reloadGeneration,
      }));
    },
  );
  createEffect(
    () => {
      const current = frameState();
      return current.kind === "loading" && !current.delayed
        ? `${props.url}:${current.reloadGeneration}`
        : undefined;
    },
    (waitingKey) => {
      if (!waitingKey) return;
      // Silence is not a failed navigation. Keep waiting on the same document;
      // offer a local reload without replaying App work or starting compute.
      const timer = setTimeout(
        () =>
          setFrameState((previous) =>
            previous.kind === "loading" ? { ...previous, delayed: true } : previous,
          ),
        12_000,
      );
      return () => clearTimeout(timer);
    },
  );
  let autoFrameRetries = 0;
  createEffect(
    () => props.url,
    () => {
      autoFrameRetries = 0;
    },
  );
  createEffect(
    () => [props.attempt?.state, frameState().kind] as const,
    ([attemptState, kind]) => {
      if (attemptState === "ready" && kind === "failed" && props.active !== false) {
        autoFrameRetries = 0;
        reload(false);
      }
    },
  );
  createEffect(
    () => ({
      retryable: isRetryable(),
      active: props.active !== false,
      reconnecting: props.reconnecting,
    }),
    (current) => {
      if (!current.retryable || !current.active || current.reconnecting) return;
      if (autoFrameRetries >= 12) return;
      // Only Factory-confirmed initial document unavailability can retry.
      // Reconnect the same GET attachment, never Start, App writes or an
      // already attached document that may contain unsaved human input.
      const timer = setTimeout(() => {
        autoFrameRetries++;
        retryDelay = Math.min(retryDelay * 2, 5_000);
        reload(false);
      }, retryDelay);
      return () => clearTimeout(timer);
    },
  );
  createEffect(
    () => ({
      attemptID: props.attemptID,
      appChannel: props.appChannel,
    }),
    (current) => {
      if (!current.attemptID) return;
      const origin = appRuntimeOrigin(
        location.origin,
        current.attemptID,
        current.appChannel ?? "app",
      );
      const ready = (event: MessageEvent) => {
        if (
          event.origin !== origin ||
          event.source !== frame?.contentWindow ||
          !event.data ||
          typeof event.data !== "object" ||
          !["factory-preview-document-ready", "factory-preview-document-failed"].includes(
            event.data.type,
          )
        )
          return;
        if (event.data.type === "factory-preview-document-failed") {
          setFrameState((previous) => ({
            kind: "failed",
            retryable: !attached && event.data.retryable === true,
            documentFailed: true,
            reloadGeneration: previous.reloadGeneration,
          }));
          return;
        }
        // The document is attached even if a nonessential image is still loading.
        // This is not App health, runtime readiness or review evidence.
        attached = true;
        const status = typeof event.data.status === "number" ? event.data.status : undefined;
        setFrameState((previous) => ({
          kind: "loaded",
          appStatus: status,
          reloadGeneration: previous.reloadGeneration,
        }));
        usePreview(activePreviewID());
      };
      window.addEventListener("message", ready);
      return () => window.removeEventListener("message", ready);
    },
  );

  function reload(resetBackoff = true) {
    if (!frame) return;
    if (resetBackoff) {
      attached = false;
      retryDelay = 1000;
    }
    setFrameState((previous) => ({
      kind: "loading",
      delayed: false,
      reloadGeneration: resetBackoff ? previous.reloadGeneration + 1 : previous.reloadGeneration,
    }));
    frame.src = props.url;
  }

  return (
    <div
      class="runtime-frame"
      aria-busy={frameState().kind === "loading" || props.reconnecting ? "true" : "false"}
    >
      <iframe
        ref={frame}
        title={`Factory ${props.title}`}
        data-runtime-attempt-id={props.attemptID}
        src={props.url}
        inert={frameState().kind !== "loaded" || props.reconnecting}
        aria-hidden={frameState().kind !== "loaded" || props.reconnecting ? "true" : undefined}
        onLoad={(event) => {
          // The initial same-origin blank document is not an attachment. A routed document
          // may be cross-origin; contentDocument is null there. Load proves document delivery,
          // not application health or readiness of an App's JavaScript.
          const document = event.currentTarget.contentDocument;
          if (document?.URL === "about:blank") return;
          // Access rejection returns Factory JSON rather than redirecting to the runtime.
          // Browsers still fire load for that HTTP error. Do not expose it as an attached Preview.
          const accessRejected =
            document?.contentType === "application/json" &&
            new URL(document.URL).pathname === "/api/runtime-access";
          const current = frameState();
          // A failed cross-origin document also fires load. Only the Preview
          // bridge can confirm attachment and suppress retries over human work.
          if (accessRejected) {
            setFrameState((previous) => ({
              kind: "failed",
              retryable: false,
              documentFailed: false,
              reloadGeneration: previous.reloadGeneration,
            }));
            return;
          }
          if (current.kind === "failed" && current.documentFailed) return;
          setFrameState((previous) => ({
            kind: "loaded",
            appStatus: previous.kind === "loaded" ? previous.appStatus : undefined,
            reloadGeneration: previous.reloadGeneration,
          }));
          usePreview(activePreviewID());
        }}
        onError={() => {
          setFrameState((previous) => ({
            kind: "failed",
            retryable: false,
            documentFailed: false,
            reloadGeneration: previous.reloadGeneration,
          }));
        }}
      />
      <Show
        when={
          props.review && props.attemptID && frameState().kind === "loaded"
            ? { review: props.review, attemptID: props.attemptID }
            : undefined
        }
      >
        {(context) => (
          <PreviewReview
            projectID={context().review.projectID}
            changeID={context().review.changeID}
            attemptID={context().attemptID}
            userID={context().review.userID}
            canDevelop={context().review.canDevelop}
            active={props.active !== false}
            onOpenTicket={context().review.onOpenTicket}
            frame={() => frame}
            runtimeOrigin={appRuntimeOrigin(
              location.origin,
              context().attemptID,
              props.appChannel ?? "app",
            )}
          />
        )}
      </Show>
      <Show
        when={
          frameState().kind === "loaded" ? appResponseNotice(appStatus(), props.app) : undefined
        }
      >
        {(notice) => (
          <div class="runtime-app-notice" role="status">
            {notice()}
          </div>
        )}
      </Show>
      <Show when={frameState().kind !== "loaded" || props.reconnecting}>
        <div
          class="runtime-frame-state empty-workspace"
          role="status"
          aria-label={`${props.title} connection`}
        >
          <Show
            when={!props.reconnecting}
            fallback={<p>Connection interrupted. Reconnecting to the same Workspace…</p>}
          >
            <p>
              {frameState().kind === "failed" &&
              isRetryable() &&
              !appProcessCause(props.app?.process)
                ? "Preview could not be reached. Reconnecting…"
                : status().headline}
            </p>
            <Show when={status().cause}>{(cause) => <p role="note">{cause()}</p>}</Show>
            <Show
              when={frameState().kind === "failed" || isDelayed() ? status().detail : undefined}
            >
              {(detail) => <p>{detail()}</p>}
            </Show>
            <Show when={waited() >= 5_000}>
              <p aria-live="off">
                {frameState().kind === "failed" ? "Trying for" : "Waiting for"}{" "}
                {waitLabel(waited())}.
              </p>
            </Show>
          </Show>
          <Show when={!props.reconnecting && (frameState().kind === "failed" || isDelayed())}>
            <button
              type="button"
              class={frameState().kind === "failed" ? "primary-button" : "quiet-button"}
              onClick={() => reload()}
            >
              Reload view
            </button>
          </Show>
        </div>
      </Show>
    </div>
  );
}
