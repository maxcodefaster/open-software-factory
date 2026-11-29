import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import type { ReviewFeedback, VisualReview } from "#conversation-domain/visual-review";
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
  state: ReviewPanelBodyState;
  compact: boolean;
  hasExternalActions: boolean;
  viewKey: string;
  active?: boolean | undefined;
  readOnly: boolean;
  feedbackID: string | undefined;
  userID: string;
  canDevelop: boolean;
  mediaURL(id: string): string;
  surfaceRect(): DOMRect | undefined;
  composer(): JSX.Element;
  guide?: JSX.Element | undefined;
  hasGuide?: boolean | undefined;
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
  const [sideTab, setSideTab] = createSignal<"feedback" | "checks">("feedback");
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
        const inlineComposerOpen = () =>
          !props.compact &&
          props.state.showComposer &&
          props.state.composerPhase.capture?.context.source !== "recording";
        const emptyDiscussion = () =>
          !props.compact &&
          !props.hasGuide &&
          props.state.visibleFeedback.length === 0 &&
          !inlineComposerOpen() &&
          !currentView().feedback.some((item) => item.state === "resolved");
        const activeSideTab = () =>
          !props.compact && props.hasGuide && !inlineComposerOpen() ? sideTab() : "feedback";
        const openCount = () =>
          currentView().feedback.filter((item) => item.state !== "resolved").length;
        return (
          <div class="review-layout" data-empty-discussion={emptyDiscussion() ? "true" : "false"}>
            <Show when={!props.compact}>
              <RecordingStage
                view={currentView()}
                viewKey={props.viewKey}
                mediaURL={props.mediaURL}
                active={props.active}
                readOnly={props.readOnly}
                locked={machine.isCommandLocked(props.state.commandState)}
                hasDraftBody={Boolean(props.state.draft.body.trim())}
                markingVideo={props.state.composerPhase.kind === "marking"}
                selectedScenario={props.state.selectedScenario}
                showRecordingComposer={
                  props.state.showComposer &&
                  props.state.composerPhase.capture?.context.source === "recording"
                }
                composer={props.composer()}
                onCancelMarking={() => props.setComposerPhase(machine.cancelVideoMarking)}
                onSelectedScenario={props.onSelectedScenario}
                onOpenComposer={() => props.setComposerPhase(machine.openComposerKeepingPosition)}
                onCapturedFrame={(captured: PanelReviewCapture) =>
                  props.setComposerPhase((prev) => machine.startVideoMarking(prev, captured))
                }
                onSelectFramePoint={(x, y, rect) =>
                  props.setComposerPhase((prev) =>
                    machine.selectVideoFramePoint(
                      prev,
                      x,
                      y,
                      calculateComposerPosition(props.surfaceRect(), rect, x, y),
                    ),
                  )
                }
                onFocusFeedback={props.onFocusFeedback}
                onError={props.onError}
                onStageReady={props.onStageReady}
              />
            </Show>
            <div
              class="review-discussion"
              data-inline-composer={inlineComposerOpen() ? "true" : undefined}
            >
              <Show when={!props.compact && props.hasGuide}>
                <div class="review-side-tabs" role="tablist" aria-label="Review details">
                  <button
                    type="button"
                    role="tab"
                    class="review-side-tab"
                    aria-selected={activeSideTab() === "feedback" ? "true" : "false"}
                    onClick={() => setSideTab("feedback")}
                  >
                    Feedback
                    <Show when={openCount() > 0}>
                      <span class="review-side-tab-count">{openCount()}</span>
                    </Show>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    class="review-side-tab"
                    aria-selected={activeSideTab() === "checks" ? "true" : "false"}
                    onClick={() => setSideTab("checks")}
                  >
                    Checks &amp; Criteria
                  </button>
                </div>
              </Show>
              <Show
                when={activeSideTab() === "checks" && props.guide}
                fallback={
                  <>
                    <Show when={inlineComposerOpen()}>{props.composer()}</Show>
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
                        props.setDraft((prev) => ({
                          ...prev,
                          replies: { ...prev.replies, [id]: value },
                        }))
                      }
                      onSeek={(item) => props.onSeek(item, currentView())}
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
                  </>
                }
              >
                {props.guide}
              </Show>
            </div>
          </div>
        );
      }}
    </Show>
  );
}
