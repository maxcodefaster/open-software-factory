import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import type { ReviewFeedback, VisualReview } from "#conversation-domain/visual-review";
import { Icon } from "../icon";
import { ReviewComposer } from "./composer";
import { executeReviewCommand, type PanelCommandContext } from "./panel-commands";
import * as machine from "./panel-machine";
import { ReviewFeedbackList } from "./panel-sections";
import { calculateComposerPosition, type PanelReviewCapture } from "./panel-state";
import { RecordingStage, type RecordingStageHandle } from "./recording-stage";

export type ReviewPanelBodyState = {
  loadState: machine.ReviewLoadState;
  commandState: machine.ReviewCommandState;
  composerPhase: machine.ComposerPhase;
  draft: machine.ReviewDraftState;
  selectedScenario: string;
  resolvedOpen: boolean;
  showComposer: boolean;
  visibleFeedback: ReviewFeedback[];
};

export function ReviewPanelBody(props: {
  changeID: string;
  state: ReviewPanelBodyState;
  compact: boolean;
  hasExternalActions: boolean;
  viewKey: string;
  active?: boolean | undefined;
  readOnly: boolean;
  feedbackID: string | undefined;
  userID: string;
  canDevelop: boolean;
  livePreview?: (() => JSX.Element) | undefined;
  onOpenPreview?: (() => void) | undefined;
  mediaURL(id: string): string;
  surfaceRect(): DOMRect | undefined;
  composer(): JSX.Element;
  onSubmitGeneral(event: SubmitEvent): void;
  onReload(): void;
  setComposerPhase(updater: (prev: machine.ComposerPhase) => machine.ComposerPhase): void;
  onSelectedScenario(id: string): void;
  onFocusFeedback(item: ReviewFeedback): void;
  onError(message: string): void;
  onStageReady(handle: RecordingStageHandle): void;
  onResolvedOpen(open: boolean): void;
  setDraft(updater: (prev: machine.ReviewDraftState) => machine.ReviewDraftState): void;
  onSeek(item: ReviewFeedback, view: VisualReview): void;
  commandContext: PanelCommandContext;
}) {
  const view = () => machine.reviewViewOf(props.state.loadState);
  const [stageMode, setStageMode] = createSignal<"recording" | "preview">("recording");
  const [stageFullscreen, setStageFullscreen] = createSignal(false);
  const [pseudoFullscreen, setPseudoFullscreen] = createSignal(false);
  let stageShell: HTMLDivElement | undefined;

  const isFullscreen = () => stageFullscreen() || pseudoFullscreen();
  const hasPreview = () => Boolean(props.livePreview || props.onOpenPreview);

  createEffect(
    () => props.changeID,
    () => {
      setStageMode("recording");
      setPseudoFullscreen(false);
    },
  );

  const onFullscreenChange = () => {
    const active = Boolean(stageShell && document.fullscreenElement === stageShell);
    setStageFullscreen(active);
    if (!active) setPseudoFullscreen(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && pseudoFullscreen()) {
      setPseudoFullscreen(false);
    }
  };
  document.addEventListener("fullscreenchange", onFullscreenChange);
  window.addEventListener("keydown", onKeyDown);
  onCleanup(() => {
    document.removeEventListener("fullscreenchange", onFullscreenChange);
    window.removeEventListener("keydown", onKeyDown);
  });

  const toggleStageFullscreen = async () => {
    if (!stageShell) return;
    if (document.fullscreenElement === stageShell) {
      await document.exitFullscreen().catch(() => {});
      setPseudoFullscreen(false);
      return;
    }
    if (pseudoFullscreen()) {
      setPseudoFullscreen(false);
      return;
    }
    try {
      await stageShell.requestFullscreen();
    } catch {
      setPseudoFullscreen(true);
    }
  };

  return (
    <Show
      when={view()}
      fallback={
        <Show
          when={props.state.loadState.kind === "failed"}
          fallback={<p role="status">Loading review… Feedback is available once it loads.</p>}
        >
          <p role="status">
            Review is unavailable. Reload review before adding feedback.
            <Show when={props.compact || props.hasExternalActions}>
              {" "}
              <button type="button" class="quiet-button" onClick={props.onReload}>
                Reload review
              </button>
            </Show>
          </p>
        </Show>
      }
    >
      {(currentView) => {
        const floatingPinnedComposerOpen = () =>
          !props.compact &&
          stageMode() === "recording" &&
          props.state.showComposer &&
          props.state.composerPhase.capture?.context.source === "recording";
        const showInlineGeneralBar = () =>
          !props.compact &&
          !props.readOnly &&
          !floatingPinnedComposerOpen() &&
          props.state.composerPhase.kind !== "marking";
        return (
          <div class="review-layout">
            <Show when={!props.compact}>
              <div
                ref={stageShell}
                class={`review-stage-shell${pseudoFullscreen() ? " is-pseudo-fullscreen" : ""}${isFullscreen() ? " is-fullscreen" : ""}`}
                data-stage-mode={stageMode()}
              >
                <div class="review-stage-bar">
                  <div class="review-stage-switch" role="tablist" aria-label="QA view mode">
                    <button
                      type="button"
                      role="tab"
                      class="review-stage-tab"
                      aria-selected={stageMode() === "recording" ? "true" : "false"}
                      onClick={() => setStageMode("recording")}
                    >
                      <Icon name="play" />
                      <span>Recording</span>
                    </button>
                    <Show when={hasPreview()}>
                      <button
                        type="button"
                        role="tab"
                        class="review-stage-tab"
                        aria-selected={stageMode() === "preview" ? "true" : "false"}
                        onClick={() => {
                          if (props.livePreview) {
                            setStageMode("preview");
                          } else {
                            props.onOpenPreview?.();
                          }
                        }}
                      >
                        <Icon name="preview" />
                        <span>Live Preview</span>
                      </button>
                    </Show>
                  </div>
                  <div class="review-stage-bar-end">
                    <button
                      type="button"
                      class="review-stage-fullscreen-btn"
                      aria-label={isFullscreen() ? "Exit fullscreen" : "Fullscreen QA stage"}
                      title={isFullscreen() ? "Exit fullscreen (Esc)" : "Fullscreen"}
                      onClick={() => void toggleStageFullscreen()}
                    >
                      <Icon name={isFullscreen() ? "close" : "fullscreen"} />
                      <span>{isFullscreen() ? "Exit" : "Fullscreen"}</span>
                    </button>
                  </div>
                </div>

                <div hidden={stageMode() === "preview" && Boolean(props.livePreview)}>
                  <RecordingStage
                    view={currentView()}
                    viewKey={props.viewKey}
                    mediaURL={props.mediaURL}
                    active={props.active && stageMode() === "recording"}
                    readOnly={props.readOnly}
                    locked={machine.isCommandLocked(props.state.commandState)}
                    hasDraftBody={Boolean(props.state.draft.body.trim())}
                    markingVideo={props.state.composerPhase.kind === "marking"}
                    selectedScenario={props.state.selectedScenario}
                    showRecordingComposer={floatingPinnedComposerOpen()}
                    composer={props.composer()}
                    onCancelMarking={() => props.setComposerPhase(machine.cancelVideoMarking)}
                    onSelectedScenario={props.onSelectedScenario}
                    onOpenComposer={() =>
                      props.setComposerPhase(machine.openComposerKeepingPosition)
                    }
                    onCapturedFrame={(captured: PanelReviewCapture) =>
                      props.setComposerPhase((prev) => machine.startVideoMarking(prev, captured))
                    }
                    onSelectFramePoint={(x, y, rect) =>
                      props.setComposerPhase((prev) =>
                        machine.selectVideoFramePoint(
                          prev,
                          x,
                          y,
                          calculateComposerPosition(
                            stageShell?.getBoundingClientRect() ?? props.surfaceRect(),
                            rect,
                            x,
                            y,
                          ),
                        ),
                      )
                    }
                    onFocusFeedback={props.onFocusFeedback}
                    onError={props.onError}
                    onStageReady={props.onStageReady}
                    onRequestStageFullscreen={() => void toggleStageFullscreen()}
                  />
                </div>
                <Show when={props.livePreview}>
                  {(renderPreview) => (
                    <div
                      class="review-live-preview-stage"
                      hidden={stageMode() !== "preview"}
                      inert={stageMode() !== "preview"}
                    >
                      {renderPreview()()}
                    </div>
                  )}
                </Show>
              </div>
            </Show>

            <div class="review-discussion">
              <Show when={showInlineGeneralBar()}>
                <ReviewComposer
                  attachmentScopeKey={`feedback:${props.changeID}:general`}
                  body={props.state.draft.body}
                  kind="thread"
                  busy={machine.isCommandBusy(props.state.commandState)}
                  locked={Boolean(machine.pendingRetryCommand(props.state.commandState))}
                  active={props.state.showComposer && !floatingPinnedComposerOpen()}
                  inlineBar={true}
                  placeholder="Add general feedback… (Enter to post)"
                  onBody={(body) => props.setDraft((prev) => ({ ...prev, kind: "thread", body }))}
                  onKind={(kind) => props.setDraft((prev) => ({ ...prev, kind }))}
                  onSubmit={props.onSubmitGeneral}
                  onCancel={() => props.setDraft((prev) => ({ ...prev, body: "" }))}
                  onDismiss={() => props.setDraft((prev) => ({ ...prev, body: "" }))}
                />
              </Show>
              <ReviewFeedbackList
                view={currentView()}
                visibleFeedback={props.state.visibleFeedback}
                compact={props.compact}
                feedbackID={props.feedbackID}
                userID={props.userID}
                canDevelop={props.canDevelop}
                readOnly={props.readOnly}
                commandState={props.state.commandState}
                replies={props.state.draft.replies}
                resolvedOpen={props.state.resolvedOpen}
                mediaURL={props.mediaURL}
                onResolvedOpen={props.onResolvedOpen}
                onReply={(id, value) =>
                  props.setDraft((prev) => ({ ...prev, replies: { ...prev.replies, [id]: value } }))
                }
                onSeek={(item) => {
                  setStageMode("recording");
                  props.onSeek(item, currentView());
                }}
                onAction={(item, action, reply) =>
                  executeReviewCommand(props.commandContext, "update", {
                    commandId: crypto.randomUUID(),
                    feedbackId: item.id,
                    expectedVersion: item.version,
                    action,
                    ...(reply ? { body: reply } : {}),
                  })
                }
              />
            </div>
          </div>
        );
      }}
    </Show>
  );
}
