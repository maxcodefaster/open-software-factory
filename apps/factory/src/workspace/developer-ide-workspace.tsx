import { createEffect, createSignal, onCleanup, Show, untrack } from "solid-js";
import {
  type ActivityNavigationRequest,
  type DevelopmentPreviewMessage,
  developmentPreviewMessage,
} from "../ide-messages";
import { selectedSourcePreparation } from "../selected-source-preparation";
import { serverCall } from "../server-functions/result";
import {
  ensureDeveloperIDE,
  ensurePersonalSource,
  ensureWorkspaceSource,
  getDeveloperIDE,
  getWorkspaceSource,
  stopDeveloperIDE,
} from "../server-functions/workspaces";
import { resolvedTheme } from "../theme";
import { createWaitElapsed, waitLabel } from "../wait-elapsed";
import { developerIDEOrigin } from "./developer-ide-origin";
import * as ide from "./developer-ide-state";

export function DeveloperIDEWorkspace(props: {
  userID: string;
  projectID: string | undefined;
  allowed: boolean;
  preparingSelection?: boolean;
  workspaceID: string | undefined;
  preparationFailure?: string | undefined;
  onRetrySelection?: (() => void) | undefined;
  onStartSelection?: (() => Promise<void>) | undefined;
  active: boolean;
  onDevelopmentPreview: (message: DevelopmentPreviewMessage) => void;
  navigation?: ActivityNavigationRequest | undefined;
  onNavigationOutcome?: ((id: string, error?: string) => void) | undefined;
}) {
  const [editorPhase, setEditorPhase] = createSignal<ide.EditorPhase>(ide.initialEditorPhase());
  const [sourcePhase, setSourcePhase] = createSignal<ide.SourcePhase>(ide.initialSourcePhase());
  const [editorRetry, setEditorRetry] = createSignal(0);
  const [sourceRetry, setSourceRetry] = createSignal(0);
  const session = ide.createDeveloperIDESession();
  const timers = ide.createWaitTimers({
    setTimeout: (callback, milliseconds) => setTimeout(callback, milliseconds),
    clearTimeout: (id) => clearTimeout(id),
  });
  let frame: HTMLIFrameElement | undefined;

  const attachment = () => editorPhase().attachment;
  const ready = () => editorPhase().kind === "ready";
  const editorState = () => editorPhase().state;
  const editorError = () => ide.editorErrorMessage(editorPhase());
  const selected = () => ide.editorSelectedWorkspace(editorPhase());
  const availableSource = () => ide.sourceAvailableWorkspace(sourcePhase());
  const sourceState = () => ide.sourceObservedState(sourcePhase());
  const fileError = () =>
    availableSource() === props.workspaceID && props.workspaceID
      ? ""
      : ide.sourceAccessMessage(
          ide.sourceErrorMessage(sourcePhase()) || props.preparationFailure || "",
        );
  const preparingFiles = () =>
    !fileError() && ready() && (!props.workspaceID || selected() !== props.workspaceID);
  const filesWaited = createWaitElapsed(() =>
    preparingFiles() ? `${props.workspaceID ?? "selection"}:${sourceState() ?? ""}` : undefined,
  );
  const editorOrigin = () => {
    const current = attachment();
    return current
      ? developerIDEOrigin(window.location.origin, props.userID, current.epoch)
      : undefined;
  };
  const editorRecovering = () => editorPhase().kind === "restarting";
  const sourceRecovering = () => sourcePhase().kind === "checking";
  const startingSelection = () => sourcePhase().kind === "starting-selection";

  const preparation = selectedSourcePreparation(async (projectID) => {
    await serverCall(
      ensurePersonalSource({ ...{ signal: AbortSignal.timeout(15_000) }, data: [projectID] }),
    );
  });
  createEffect(
    () => [props.projectID, props.allowed, props.preparingSelection] as const,
    ([projectID, allowed, preparingSelection]) =>
      preparation.select(allowed && !preparingSelection ? projectID : undefined),
  );

  const { retrySource, startSelection } = ide.createDeveloperIDEActions({
    session,
    timers,
    props,
    getEditorPhase: editorPhase,
    setEditorPhase,
    getSourcePhase: sourcePhase,
    setSourcePhase,
    ensureSource: (signal, id) => serverCall(ensureWorkspaceSource({ ...{ signal }, data: [id] })),
    stopEditor: (signal) => serverCall(stopDeveloperIDE({ ...{ signal }, data: [] })),
    readEditor: (signal) => serverCall(getDeveloperIDE({ ...{ signal }, data: [] })),
    onRetrySourceObservation: () => setSourceRetry((value) => value + 1),
    onRestartConfirmed: () => setEditorRetry((value) => value + 1),
  });

  createEffect(
    () => {
      const phase = editorPhase();
      return phase.kind === "loading-frame"
        ? `${phase.attachment.epoch}:${editorRetry()}`
        : undefined;
    },
    (loadingKey) => {
      if (!loadingKey) return;
      setEditorPhase((prev) => ide.setEditorSlowPhase(prev, false));
      const timer = setTimeout(
        () => setEditorPhase((prev) => ide.setEditorSlowPhase(prev, true)),
        30_000,
      );
      return () => clearTimeout(timer);
    },
  );

  createEffect(
    () => [props.projectID, props.allowed, editorRetry()] as const,
    ([projectID, allowed, retry]) =>
      ide.syncEditorObservation({
        projectID,
        allowed,
        retry,
        session,
        timers,
        ensure: (signal, id) => serverCall(ensureDeveloperIDE({ ...{ signal }, data: [id] })),
        read: (signal) => serverCall(getDeveloperIDE({ ...{ signal }, data: [] })),
        setEditorPhase,
      }),
  );

  createEffect(
    () => [props.workspaceID, props.allowed, sourceRetry()] as const,
    ([workspaceID, allowed]) =>
      ide.syncSourceObservation({
        workspaceID,
        allowed,
        session,
        timers,
        read: (signal, id) => serverCall(getWorkspaceSource({ ...{ signal }, data: [id] })),
        setSourcePhase,
      }),
  );

  createEffect(
    () =>
      [
        props.workspaceID,
        props.allowed,
        availableSource(),
        selected(),
        ready(),
        props.active,
        editorOrigin(),
      ] as const,
    ([workspaceID, allowed, sourceID, selectedID, editorReady, active, origin]) =>
      ide.postWorkspaceSelection(
        frame,
        origin,
        active,
        allowed,
        editorReady,
        workspaceID,
        sourceID,
        selectedID,
      ),
  );

  createEffect(
    () => [props.allowed, ready(), editorOrigin(), resolvedTheme(), props.active] as const,
    ([allowed, editorReady, origin, theme]) =>
      ide.postThemePreference(frame, origin, allowed, editorReady, theme),
  );

  createEffect(
    () =>
      [
        props.navigation,
        props.workspaceID,
        props.allowed,
        props.active,
        selected(),
        ready(),
        editorOrigin(),
      ] as const,
    ([target, workspaceID, allowed, active, selectedID, editorReady, origin]) =>
      ide.postActivityNavigation(
        frame,
        origin,
        active,
        allowed,
        editorReady,
        workspaceID,
        selectedID,
        target,
        session,
      ),
  );

  const unbindMessages = ide.bindEditorWindowMessages({
    props,
    frame: () => frame,
    origin: editorOrigin,
    selectedWorkspaceID: selected,
    session,
    parsePreview: (raw) => developmentPreviewMessage(raw),
    onReady: () => setEditorPhase(ide.markEditorReadyMessage),
    onWorkspaceSelected: (id) =>
      setEditorPhase((prev) => ide.markEditorWorkspaceSelected(prev, id)),
  });
  onCleanup(() => {
    unbindMessages();
    preparation.close();
    session.abortAll();
  });

  const reloadFrame = () => {
    const currentAttachment = attachment();
    if (!ready() && frame && currentAttachment) frame.src = currentAttachment.url;
  };

  // Automatically recover transient editor failures with bounded backoff while visible.
  let editorBackoffMS = 1_000;
  let editorAutoAttempts = 0;
  createEffect(
    () =>
      [
        ready(),
        editorError(),
        editorState(),
        props.projectID,
        props.allowed,
        props.active,
        editorRecovering(),
      ] as const,
    ([isReady, err, state, projectID, allowed, active, recovering]) => {
      if (isReady) {
        editorBackoffMS = 1_000;
        editorAutoAttempts = 0;
        return;
      }
      if (!active || !allowed || !projectID || recovering || editorAutoAttempts >= 4) return;
      const terminal = ide.TERMINAL_STATES.has(state ?? "");
      if (!err && !terminal) return;
      const delay = editorBackoffMS;
      editorBackoffMS = Math.min(editorBackoffMS * 2, 15_000);
      editorAutoAttempts++;
      const timer = setTimeout(() => {
        // Never trigger a blocking window.confirm() automatically for terminal editors;
        // transient connection/load errors retry non-destructively.
        if (!terminal) {
          reloadFrame();
          setEditorRetry((value) => value + 1);
        }
      }, delay);
      onCleanup(() => clearTimeout(timer));
    },
  );

  // Automatically recover transient file access failures with bounded backoff while visible.
  let sourceBackoffMS = 1_000;
  let sourceAutoAttempts = 0;
  createEffect(
    () =>
      [
        availableSource(),
        fileError(),
        props.workspaceID,
        props.allowed,
        props.active,
        sourceRecovering(),
        startingSelection(),
      ] as const,
    ([available, err, workspaceID, allowed, active, recovering, starting]) => {
      if (workspaceID && available === workspaceID) {
        sourceBackoffMS = 1_000;
        sourceAutoAttempts = 0;
        return;
      }
      if (!active || !allowed || !err || recovering || starting || sourceAutoAttempts >= 4) return;
      const delay = sourceBackoffMS;
      sourceBackoffMS = Math.min(sourceBackoffMS * 2, 15_000);
      sourceAutoAttempts++;
      const timer = setTimeout(() => {
        if (!workspaceID && props.onRetrySelection) props.onRetrySelection();
        else if (!workspaceID && props.onStartSelection) void startSelection();
        else void retrySource();
      }, delay);
      onCleanup(() => clearTimeout(timer));
    },
  );

  return (
    <div
      class="runtime-workspace-tab"
      hidden={!props.active}
      inert={!props.active || !props.allowed}
    >
      <div class="runtime-workspace">
        <Show
          when={attachment()}
          fallback={
            <div class="empty-workspace" role="status">
              <p>{ide.editorPlaceholderMessage(editorPhase())}</p>
            </div>
          }
        >
          {(current) => (
            <div
              class="runtime-frame"
              inert={
                ready() &&
                (selected() !== props.workspaceID || availableSource() !== props.workspaceID)
              }
              aria-busy={!ready() || selected() !== props.workspaceID ? "true" : "false"}
            >
              <iframe
                title="Factory IDE"
                ref={frame}
                src={`${current().url}&theme=${untrack(resolvedTheme)}`}
                data-editor-epoch={current().epoch}
                data-workspace-id={selected()}
                onLoad={(event) => {
                  if (event.currentTarget.contentDocument?.contentType === "application/json")
                    setEditorPhase((prev) =>
                      ide.markEditorRestartFailed(prev, "Refreshing editor access automatically…"),
                    );
                }}
                onError={() =>
                  ide.scheduleFrameReload({
                    session,
                    timers,
                    onReconnecting: (value) =>
                      setEditorPhase((prev) => ide.setEditorFrameReconnecting(prev, value)),
                    reloadFrame,
                  })
                }
              />
              <Show
                when={
                  !ready() ||
                  editorError() ||
                  editorRecovering() ||
                  (ready() && Boolean(props.workspaceID) && selected() !== props.workspaceID)
                }
              >
                <div class="runtime-frame-state empty-workspace" role="status">
                  <p>
                    {!ready() || editorError() || editorRecovering()
                      ? ide.editorFrameOverlayMessage(editorPhase())
                      : "Opening your workspace…"}
                  </p>
                </div>
              </Show>
            </div>
          )}
        </Show>
        <Show when={preparingFiles()}>
          <div class="editor-source-status" role="status">
            Opening Workspace…
            <Show when={filesWaited() >= 5_000}>
              <small aria-live="off">
                {" "}
                {ide.sourceWaitDetailMessage(sourceState())}, {waitLabel(filesWaited())} in this
                step.
              </small>
            </Show>
          </div>
        </Show>
        <Show when={sourceState() === "paused" && availableSource() === props.workspaceID}>
          <div class="editor-source-status editor-paused-status" role="status">
            Your files and unsaved edits are safe. Opening a file wakes the workspace without
            starting the coding agent.
          </div>
        </Show>
        <Show
          when={
            fileError() ||
            sourcePhase().checkMessage ||
            startingSelection() ||
            sourceRecovering() ||
            editorRecovering()
          }
        >
          <div class="editor-recovery" role="status">
            <Show when={fileError()}>
              <p>{fileError()}</p>
            </Show>
            <Show when={sourcePhase().checkMessage}>
              <p role="status" aria-label="File access check">
                {sourcePhase().checkMessage}
              </p>
            </Show>
            <Show when={startingSelection() || sourceRecovering() || editorRecovering()}>
              <p>
                {startingSelection()
                  ? "Starting workspace…"
                  : editorRecovering()
                    ? "Reconnecting editor…"
                    : "Reconnecting workspace files…"}
              </p>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );
}
