import { For, Show } from "solid-js";
import type { CandidateReviewResult } from "#conversation-domain/candidate-review";
import { deliveryCleanupProgress } from "#interface-domain/ticket-progress";
import { forgejoSsoURL } from "../source-review";
import { isActiveTurnState } from "./ticket-state-helpers";

export type TicketCheckDetails = {
  deliveryPolicyId?: string | undefined;
  openReviewThreads?: number | undefined;
  checksStopId?: string | undefined;
  checksRetryAttemptId?: string | undefined;
  verificationState?: string | undefined;
  verificationSummary?: string | undefined;
  verificationPreparationFailure?: string | undefined;
  verificationComputeWait?: boolean | undefined;
  verificationFailureKind?: string | undefined;
  correctionState?: string | undefined;
  actionRunUrl?: string | undefined;
  reviewState?: string | undefined;
  reviewCurrent?: boolean | undefined;
  reviewSummary?: string | undefined;
  reviewUi?: "checked" | "not-applicable" | "unverified" | undefined;
  reviewCriteria?: CandidateReviewResult["criteria"] | undefined;
  reviewFindings?: CandidateReviewResult["findings"] | undefined;
  approvedAt?: string | undefined;
  promotionState?: string | undefined;
  promotionFailure?: string | undefined;
  cleanupError?: string | undefined;
};

function checksWaitingForCapacity(details: TicketCheckDetails | undefined) {
  return Boolean(
    details?.verificationComputeWait &&
      ["pending", "runner-starting"].includes(details.verificationState ?? "") &&
      !details.verificationPreparationFailure &&
      !details.checksStopId &&
      !details.checksRetryAttemptId &&
      !details.reviewState &&
      !isActiveTurnState(details.correctionState),
  );
}

const checkCapacityMessage =
  "Factory will start checks automatically when capacity is available. The submitted version is retained. Delivery stays blocked until checks and independent review pass.";

export function TicketChecks(props: {
  details: TicketCheckDetails | undefined;
  building: boolean;
  preparing?: boolean | undefined;
  paused?: boolean | undefined;
  unsubmitted?: boolean | undefined;
  inactive?: boolean | undefined;
  fallback?: string | undefined;
}) {
  const unsubmitted = () =>
    !props.details?.checksStopId &&
    props.unsubmitted &&
    !props.details?.reviewCurrent &&
    Boolean(props.details?.verificationState);
  const passed = () =>
    !unsubmitted() &&
    props.details?.verificationState === "succeeded" &&
    props.details?.reviewState === "passed";
  const waitingForCapacity = () =>
    !unsubmitted() &&
    !props.building &&
    !props.paused &&
    !props.inactive &&
    checksWaitingForCapacity(props.details);
  const label = () => {
    if (props.details?.checksStopId) return "Checks paused";
    if (props.paused) return "Coding paused";
    if (isActiveTurnState(props.details?.correctionState))
      return "Automatic correction in progress";
    if (!unsubmitted() && ["pending", "running"].includes(props.details?.reviewState ?? ""))
      return "Independent review in progress";
    if (props.building)
      return props.preparing ? "Preparing implementation" : "Implementation in progress";
    if (unsubmitted()) return "Corrections not submitted";
    switch (props.details?.verificationState) {
      case "succeeded":
        return props.details?.reviewState === "passed"
          ? "Checks & review passed"
          : props.details?.reviewState === "changes-requested"
            ? "Review found defects"
            : props.details?.reviewState === "incomplete"
              ? "Auto-review incomplete"
              : ["failed", "stopped", "uncertain"].includes(props.details?.reviewState ?? "")
                ? "Auto-review interrupted"
                : "Running auto-review";
      case "failed":
        return props.details?.verificationFailureKind === "execution-failed"
          ? "Check environment failed"
          : "Checks need attention";
      case "running":
        return "Checks running";
      case "runner-starting":
      case "pending":
        return props.details?.verificationPreparationFailure
          ? "Check preparation needs attention"
          : waitingForCapacity()
            ? "Waiting for check capacity"
            : "Preparing checks";
      case "cancelled":
        return "Checks stopped";
      default:
        return undefined;
    }
  };
  const busy = () =>
    !props.paused &&
    !props.details?.checksStopId &&
    (isActiveTurnState(props.details?.correctionState) ||
      props.building ||
      (!unsubmitted() &&
        (["pending", "runner-starting", "running"].includes(
          props.details?.verificationState ?? "",
        ) ||
          (props.details?.verificationState === "succeeded" &&
            (!props.details.reviewState ||
              ["pending", "running"].includes(props.details.reviewState))))));
  return (
    <Show when={label()} fallback={props.fallback ? <span>{props.fallback}</span> : undefined}>
      <details class="ticket-checks">
        <summary>
          <Show when={!busy()}>
            <span class={`check-indicator ${passed() ? "passed" : "attention"}`} aria-hidden="true">
              {passed() ? "✓" : "!"}
            </span>
          </Show>
          <span>{label()}</span>
        </summary>
        <div class="ticket-check-details">
          <Show
            when={props.building && !props.details?.reviewCurrent}
            fallback={
              <Show when={!props.details?.checksRetryAttemptId}>
                <p>
                  {unsubmitted()
                    ? "Earlier checks do not verify the retained corrections. Finish and submit them before review."
                    : props.details?.checksStopId
                      ? "The submitted version is retained. Resume checks to continue verification and independent review without repeating implementation."
                      : props.details?.promotionState
                        ? "The exact verified version was merged. Main Preview status is reported separately."
                        : props.details?.approvedAt
                          ? "Checks and independent review assessed the exact submitted version. Delivery is approved."
                          : passed()
                            ? "Checks and independent review assess the exact submitted version. Delivery still needs your approval."
                            : waitingForCapacity()
                              ? checkCapacityMessage
                              : "Checks and independent review assess the exact submitted version. Delivery stays blocked until both pass."}
                </p>
              </Show>
            }
          >
            <p>
              {props.details?.verificationState
                ? "Earlier check results do not approve these corrections."
                : props.preparing
                  ? "Work starts automatically when preparation finishes. Your requirements and existing code are retained."
                  : "The coding agent is implementing the approved requirements. Checks and independent review follow source submission."}
            </p>
          </Show>
          <Show when={forgejoSsoURL(props.details?.actionRunUrl)}>
            {(href) => (
              <a href={href()} target="_blank" rel="noreferrer">
                Open Forgejo checks
              </a>
            )}
          </Show>
          <Show
            when={
              props.details?.verificationSummary && (!props.building || props.details.reviewCurrent)
            }
          >
            <p>{props.details?.verificationSummary}</p>
          </Show>
          <Show
            when={
              !unsubmitted() &&
              ["pending", "runner-starting"].includes(props.details?.verificationState ?? "") &&
              props.details?.verificationPreparationFailure
            }
          >
            <p>Last preparation issue: {props.details?.verificationPreparationFailure}</p>
          </Show>
          <Show when={props.details?.reviewSummary}>
            <p>{props.details?.reviewSummary}</p>
          </Show>
          <Show when={props.details?.deliveryPolicyId}>
            <p>
              Delivery was authorized by the Project delegation, not an individual human review.
            </p>
          </Show>
          <For each={props.details?.reviewFindings}>
            {(finding) => (
              <details>
                <summary>
                  {finding.severity === "blocking" ? "Defect" : "Suggestion"} · {finding.title}
                </summary>
                <p>{finding.explanation}</p>
                <Show when={finding.path}>
                  <p>
                    <code>
                      {finding.path}
                      {finding.line ? `:${finding.line}` : ""}
                    </code>
                  </p>
                </Show>
                <p>{finding.reproduction}</p>
              </details>
            )}
          </For>
          <Show when={props.details?.promotionState}>
            <p>Main Preview · {props.details?.promotionState}</p>
          </Show>
          <Show when={props.details?.promotionFailure}>
            {(failure) => <p role="note">{failure()}</p>}
          </Show>
          <Show when={props.details?.cleanupError}>
            <p>
              {props.details?.promotionState === "succeeded"
                ? deliveryCleanupProgress(props.details?.cleanupError)
                : "Main Preview did not become ready. The previous Preview is retained."}
            </p>
          </Show>
        </div>
      </details>
    </Show>
  );
}
