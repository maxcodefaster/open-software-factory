import { createEffect, For, Show } from "solid-js";
import type { ReviewFeedback, VisualReview } from "#conversation-domain/visual-review";
import { Icon } from "../icon";
import { scenarioStatusLabel } from "./panel-state";
import { reviewTime } from "./playback";

function chapterIcon(status: VisualReview["scenarios"][number]["status"]): string {
  if (status === "passed") return "✓";
  if (status === "failed") return "✕";
  if (status === "unverified") return "○";
  return "·";
}

function compactScenarioNote(scenario: VisualReview["scenarios"][number]): string | undefined {
  if (scenario.status === "passed") return undefined;
  const raw = (scenario.observed || scenario.expected || "").replace(/\s+/g, " ").trim();
  if (!raw) {
    return scenario.status === "unverified"
      ? "Check this flow manually in Live Preview."
      : undefined;
  }
  const firstSentence = raw.split(/(?<=[.!?])\s+/)[0] ?? raw;
  return firstSentence.length > 140 ? `${firstSentence.slice(0, 137).trimEnd()}…` : firstSentence;
}

export function RecordingSurfaceOverlays(props: {
  view: VisualReview;
  playhead: number;
  readOnly: boolean;
  videoReady: boolean;
  locked: boolean;
  markingVideo: boolean;
  commentButtonRef: (el: HTMLButtonElement) => void;
  onCancelMarkingOnEscape(event: KeyboardEvent): void;
  onToggleComment(): void;
  onSelectPoint(x: number, y: number, rect: DOMRect): void;
  onFocusFeedback(item: ReviewFeedback): void;
}) {
  return (
    <>
      <Show when={!props.markingVideo && props.view.recording?.state === "complete"}>
        <For each={props.view.feedback} keyed={(item) => item.id}>
          {(item, index) => {
            const point = () => {
              const annotation = item().annotation;
              return annotation?.source === "recording" &&
                annotation.recordingId === props.view.recording?.id &&
                Math.abs(annotation.timestampMs / 1000 - props.playhead) <= 0.35
                ? annotation.region
                : undefined;
            };
            return (
              <Show when={point()}>
                {(region) => (
                  <button
                    type="button"
                    class="review-video-pin"
                    aria-label={`Open QA feedback ${index() + 1}`}
                    style={{ left: `${region().x * 100}%`, top: `${region().y * 100}%` }}
                    onClick={() => props.onFocusFeedback(item())}
                  >
                    {index() + 1}
                  </button>
                )}
              </Show>
            );
          }}
        </For>
      </Show>
      <Show when={props.view.recording?.state === "complete" && !props.readOnly}>
        <button
          ref={props.commentButtonRef}
          type="button"
          class="review-comment-fab quiet-button"
          disabled={!props.videoReady || props.locked}
          aria-pressed={props.markingVideo ? "true" : "false"}
          onKeyDown={props.onCancelMarkingOnEscape}
          onClick={props.onToggleComment}
        >
          <Icon name="comment" />
          {props.markingVideo ? "Cancel" : "Comment"}
        </button>
      </Show>
      <Show when={props.markingVideo}>
        <button
          type="button"
          class="review-video-selection"
          aria-label="Choose a point on the paused QA frame"
          onKeyDown={props.onCancelMarkingOnEscape}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const x =
              event.detail === 0
                ? 0.5
                : Math.max(0, Math.min(0.999, (event.clientX - rect.x) / rect.width));
            const y =
              event.detail === 0
                ? 0.5
                : Math.max(0, Math.min(0.999, (event.clientY - rect.y) / rect.height));
            props.onSelectPoint(x, y, rect);
          }}
        >
          <span>Click anywhere on the frame to pin a comment</span>
        </button>
      </Show>
    </>
  );
}

/**
 * Horizontal chapter strip synchronized with video playback:
 * - Auto-scrolls the active chapter pill into view as the video plays.
 * - Passed chapters show zero Expected/Observed prose (just `✓ Title · 0:04`).
 * - Failed or manual-check chapters show at most one crisp single-line note.
 */
export function RecordingScenarioSummary(props: {
  view: VisualReview;
  selectedScenario: string;
  onSelectScenario(scenario: VisualReview["scenarios"][number]): void;
}) {
  let stripEl: HTMLFieldSetElement | undefined;

  createEffect(
    () => props.selectedScenario,
    (activeId) => {
      if (!activeId || !stripEl) return;
      const el = stripEl.querySelector<HTMLButtonElement>(
        `button[data-scenario-id="${CSS.escape(activeId)}"]`,
      );
      if (el?.isConnected) {
        el.scrollIntoView({
          inline: "nearest",
          block: "nearest",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
      }
    },
  );

  const activeScenario = () =>
    props.view.scenarios.find((item) => item.id === props.selectedScenario);
  const activeNote = () => {
    const scenario = activeScenario();
    return scenario ? compactScenarioNote(scenario) : undefined;
  };

  return (
    <Show when={props.view.scenarios.length > 0}>
      <div class="review-chapter-strip-wrap">
        <fieldset ref={stripEl} class="review-chapter-strip" aria-label="QA chapters">
          <legend class="sr-only">QA chapters</legend>
          <For each={props.view.scenarios} keyed={(scenario) => scenario.id}>
            {(scenario) => {
              const showTime = () =>
                scenario().observationKind !== "source" &&
                props.view.recording?.state === "complete" &&
                scenario().hasRecordingPosition !== false;
              const status = () => scenario().status ?? "unfinished";
              return (
                <button
                  type="button"
                  data-scenario-id={scenario().id}
                  class={`review-chapter-pill is-${status()}`}
                  aria-pressed={props.selectedScenario === scenario().id ? "true" : "false"}
                  title={`${scenarioStatusLabel(scenario().status)} · ${scenario().title}`}
                  onClick={() => props.onSelectScenario(scenario())}
                >
                  <span class={`review-chapter-mark is-${status()}`} aria-hidden="true">
                    {chapterIcon(scenario().status)}
                  </span>
                  <span class="review-chapter-title">{scenario().title}</span>
                  <Show when={showTime()}>
                    <span class="review-chapter-time">
                      {reviewTime(scenario().startedMs / 1000, true)}
                    </span>
                  </Show>
                  <Show when={status() === "unverified"}>
                    <span class="review-chapter-tag">Check manually</span>
                  </Show>
                </button>
              );
            }}
          </For>
        </fieldset>
        <Show when={activeNote()}>
          {(note) => (
            <p
              class={`review-chapter-note is-${activeScenario()?.status ?? "unverified"}`}
              role="note"
            >
              <strong>
                {activeScenario()?.status === "failed" ? "Failed:" : "Check manually:"}
              </strong>{" "}
              {note()}
            </p>
          )}
        </Show>
      </div>
    </Show>
  );
}
