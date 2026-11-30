import { createSignal, For, Show } from "solid-js";
import {
  type LearningView,
  learningBatchAgeMs,
  maxCalibrationGrades,
} from "#conversation-domain/learning";
import { SettingsCard } from "../ui/settings-controls";
import { SettingsDialog } from "../ui/settings-dialog";
import "./settings.css";
import { type LearningDecision, LearningEditPreview } from "./edit-preview";
import { learningTargetLabels } from "./flow";
import { LearningFlow } from "./learning-flow";
import { LearningEvidenceDetails, LearningHistory } from "./learning-history";
import { type LearningReviewNow, ReviewNow } from "./review-now";
import { money, plural, sum, WorkChart, waitingDate } from "./work-chart";

export type { LearningReviewNow };
export { WorkChart };

const waitingClock = (since: string) => {
  const due = Date.parse(since) + learningBatchAgeMs;
  const clock = `${waitingDate(new Date(due).toISOString())} UTC`;
  return due > Date.now()
    ? `Starts at 6 selected cases or ${clock}.`
    : `24h threshold passed (${clock}); starts on the next background pass.`;
};
const fewCases = 10;
const calibrationNote = (calibration: LearningView["calibration"]) => {
  switch (calibration.state) {
    case "running":
      return "Calibrating judge on fixed cases before work review starts.";
    case "passed":
      return "Judge calibrated on fixed cases.";
    case "retrying":
      return `Calibration retrying (${calibration.attempts} of ${maxCalibrationGrades} attempts) before next review.`;
    case "closed":
      return `Calibration failed after ${maxCalibrationGrades} attempts. Update the Planning model or judge instructions to resume.`;
    case "unconfirmed":
      return "Last calibration call is unconfirmed and will not auto-retry.";
    default:
      return "First review starts with fixed judge calibration cases.";
  }
};

export function LearningDashboard(props: {
  view: LearningView;
  busy?: boolean;
  refreshBusy?: boolean;
  onRefresh?: (() => void) | undefined;
  onToggle?: (() => void) | undefined;
  onAutomaticToggle?: (() => void) | undefined;
  onDecide?: LearningDecision | undefined;
  onRollback?: ((id: string, revisionId: string) => void) | undefined;
  onReviewNow?: LearningReviewNow | undefined;
  onOpenTicket?: ((id: string, projectId: string) => void) | undefined;
}) {
  let dashboard: HTMLElement | undefined;
  let reviewNowAnchor: HTMLDivElement | undefined;
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [methodOpen, setMethodOpen] = createSignal(false);
  const [evidenceProposalId, setEvidenceProposalId] = createSignal<string | undefined>();
  const [focusedReviewId, setFocusedReviewId] = createSignal<string | undefined>();
  const [focusedComparisonId, setFocusedComparisonId] = createSignal<string | undefined>();

  const total = (key: Parameters<typeof sum>[1]) => sum(props.view.days, key);
  const knownCost = () =>
    props.view.days.reduce((total, day) => total + BigInt(day.knownNanoUSD), 0n).toString();
  const proposed = () => props.view.proposals.filter((proposal) => proposal.state === "proposed");
  const evidenceProposal = () =>
    evidenceProposalId()
      ? props.view.proposals.find((item) => item.id === evidenceProposalId())
      : undefined;

  function openHistory(reviewId?: string, comparisonId?: string) {
    setFocusedReviewId(reviewId);
    setFocusedComparisonId(comparisonId);
    setHistoryOpen(true);
  }

  function inspectRecord(id: string) {
    if (id.startsWith("work-review-")) {
      openHistory(id.slice("work-review-".length), undefined);
      return;
    }
    if (id.startsWith("work-comparison-")) {
      openHistory(undefined, id.slice("work-comparison-".length));
      return;
    }
    setHistoryOpen(false);
    queueMicrotask(() => {
      const target = dashboard?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
      target?.scrollIntoView({ block: "center", behavior: "instant" });
      target?.focus({ preventScroll: true });
    });
  }

  function inspectSource(reviewId: string, reference: string, kind: "case" | "evidence") {
    setEvidenceProposalId(undefined);
    openHistory(reviewId, undefined);
    const review = props.view.reviews.find((item) => item.id === reviewId);
    if (!review) return;
    let targetId: string | undefined;
    for (const [caseIndex, item] of review.cases.entries()) {
      if (kind === "case" && item.id === reference) targetId = `work-case-${reviewId}-${caseIndex}`;
      const evidenceIndex = item.evidence.findIndex((source) => source.id === reference);
      if (kind === "evidence" && evidenceIndex >= 0)
        targetId = `work-evidence-${reviewId}-${caseIndex}-${evidenceIndex}`;
    }
    if (!targetId) return;
    const focusId = targetId;
    requestAnimationFrame(() => {
      const target = document.getElementById(focusId);
      target?.scrollIntoView({ block: "center", behavior: "instant" });
      target?.focus({ preventScroll: true });
    });
  }

  return (
    <section class="learning-dashboard" aria-label="Factory monitoring" ref={dashboard}>
      {/* 1. Hero Self-Learning Pipeline Visualization */}
      <Show when={props.view.projectId}>
        <SettingsCard class="work-hero-card">
          <LearningFlow
            view={props.view}
            busy={props.busy}
            onInspect={inspectRecord}
            onOpenHistory={() => openHistory()}
            onResumeLearning={
              props.view.canManage && !props.view.enabled ? props.onToggle : undefined
            }
            onScrollToReviewNow={() => {
              reviewNowAnchor?.scrollIntoView({ block: "center", behavior: "smooth" });
              reviewNowAnchor?.querySelector<HTMLButtonElement>("button")?.focus();
            }}
          />
        </SettingsCard>
      </Show>

      {/* 2. Pending Proposals & Waiting Review Action */}
      <Show
        when={
          props.view.projectId &&
          (proposed().length > 0 || props.view.waiting > 0 || props.view.reviewRunning)
        }
      >
        <SettingsCard
          title={
            proposed().length > 0
              ? `Pending proposals · ${proposed().length}`
              : props.view.reviewRunning
                ? "Active review"
                : "Queued for review"
          }
          description={
            proposed().length > 0
              ? "Review grounded suggestions before applying or sharing as a Ticket."
              : undefined
          }
        >
          <Show when={props.view.waiting}>
            <div class="work-waiting-bar" ref={reviewNowAnchor}>
              <p class="work-note" data-waiting={props.view.waiting}>
                {props.view.waiting} selected {props.view.waiting === 1 ? "case is" : "cases are"}{" "}
                waiting for a review.{" "}
                {!props.view.enabled
                  ? "Paused while learning is off."
                  : props.view.waitingSince
                    ? waitingClock(props.view.waitingSince)
                    : "Starts at 6 selected cases or after 24 hours."}
              </p>
              <Show when={props.view.canManage && props.view.enabled}>
                <ReviewNow view={props.view} busy={props.busy} onReviewNow={props.onReviewNow} />
              </Show>
            </div>
          </Show>
          <Show when={!props.view.waiting && props.view.reviewRunning}>
            <p class="work-note" role="status" data-review-state>
              A review of this work is running.
            </p>
          </Show>
          <Show when={proposed().length > 0}>
            <ol class="work-proposals">
              <For each={proposed()}>
                {(proposal) => (
                  <li id={`work-proposal-${proposal.id}`} tabindex="-1" class="work-proposal">
                    <div class="work-proposal-heading">
                      <h4>{proposal.content.title}</h4>
                      <span class="work-proposal-target">
                        {learningTargetLabels[proposal.content.target]}
                      </span>
                    </div>
                    <p>{proposal.content.change}</p>
                    <div class="work-proposal-actions">
                      <LearningEditPreview
                        proposal={proposal}
                        busy={props.busy ?? false}
                        canRequest={props.view.canManage}
                        onDecide={props.onDecide}
                      />
                      <button
                        type="button"
                        class="quiet-button"
                        onClick={() => setEvidenceProposalId(proposal.id)}
                      >
                        Why this change
                      </button>
                      <Show when={props.view.canManage}>
                        <Show when={!proposal.content.edit}>
                          <button
                            class="quiet-button"
                            type="button"
                            disabled={props.busy}
                            onClick={() =>
                              props.onDecide?.(proposal.id, "create-ticket", proposal.private)
                            }
                          >
                            {proposal.private ? "Share as Ticket" : "Create Ticket"}
                          </button>
                        </Show>
                        <button
                          class="text-button"
                          type="button"
                          disabled={props.busy}
                          onClick={() => props.onDecide?.(proposal.id, "dismiss", false)}
                        >
                          Dismiss
                        </button>
                      </Show>
                    </div>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </SettingsCard>
      </Show>

      {/* 3. Automation Policy Card (Vercel-style rows + footer) */}
      <Show when={props.view.projectId}>
        <SettingsCard
          title="Learning policy"
          titleId="work-learning-title"
          description="Control automatic background reviews and compared Skill updates."
          footerHint={
            <span
              data-calibration={
                !["passed", "none"].includes(props.view.calibration.state)
                  ? props.view.calibration.state
                  : undefined
              }
            >
              {!["passed", "none"].includes(props.view.calibration.state)
                ? calibrationNote(props.view.calibration)
                : `${total("observed")} observed · ${total("selected")} selected · ${total("reviewed")} reviewed`}
            </span>
          }
          footer={
            <>
              <button type="button" class="quiet-button" onClick={() => setMethodOpen(true)}>
                How reviews work
              </button>
              <button type="button" class="quiet-button" onClick={() => openHistory()}>
                History &amp; evidence ({props.view.reviews.length})
              </button>
            </>
          }
        >
          <div class="settings-rows">
            <div class="settings-row">
              <div class="settings-row-copy">
                <span class="work-learning-inline">
                  <span
                    class="work-state-dot"
                    data-enabled={props.view.enabled ? "true" : "false"}
                  />
                  <strong>{props.view.enabled ? "Automatic review on" : "Learning paused"}</strong>
                </span>
                <small>
                  {!props.view.parentEnabled && props.view.scope === "personal"
                    ? "Project learning is paused. Your personal setting cannot override it."
                    : "Batched review after 6 selected cases or 24 hours."}
                </small>
              </div>
              <Show when={props.view.canManage}>
                <div class="settings-row-control">
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={
                      props.busy || (!props.view.parentEnabled && props.view.scope === "personal")
                    }
                    onClick={props.onToggle}
                  >
                    {props.view.enabled ? "Pause learning" : "Resume learning"}
                  </button>
                </div>
              </Show>
            </div>

            <div class="settings-row">
              <div class="settings-row-copy">
                <strong>
                  Automatic Skill updates · {props.view.automaticSkills ? "Allowed" : "Off"}
                </strong>
                <small>
                  Small compared edits to enabled Planning Skills after isolated replays and judge
                  pass.
                </small>
              </div>
              <Show when={props.view.canManage}>
                <div class="settings-row-control">
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={props.busy || (!props.view.enabled && !props.view.automaticSkills)}
                    onClick={props.onAutomaticToggle}
                  >
                    {props.view.automaticSkills
                      ? "Stop automatic Skill updates"
                      : "Allow compared Skill updates"}
                  </button>
                </div>
              </Show>
            </div>
          </div>
        </SettingsCard>

        <LearningHistory
          view={props.view}
          busy={props.busy}
          onRollback={props.onRollback}
          onOpenTicket={props.onOpenTicket}
        />
      </Show>

      {/* 4. Work, quality & cost Card */}
      <SettingsCard
        title="Work, quality & cost"
        description={
          props.view.scope === "personal"
            ? "Last 28 days of your private work."
            : "Last 28 days of settled work and review coverage."
        }
        actions={
          <Show when={props.onRefresh}>
            {(refresh) => (
              <button
                type="button"
                class="quiet-button work-refresh"
                disabled={props.refreshBusy ?? props.busy}
                onClick={() => refresh()()}
              >
                Refresh observations
              </button>
            )}
          </Show>
        }
      >
        <dl class="work-summary">
          <div>
            <dt>Settled operations</dt>
            <dd>{total("operations")}</dd>
          </div>
          <div>
            <dt>Evidence reviewed</dt>
            <dd>
              {total("reviewed")}
              <small> / {total("selected")} selected</small>
            </dd>
          </div>
          <div>
            <dt>Avoidable rework</dt>
            <dd>
              {total("reworkKnown") ? `${total("avoidable")} / ${total("reworkKnown")}` : "Unknown"}
              <small>
                {total("reworkKnown")
                  ? total("reworkKnown") < fewCases
                    ? " too few for a rate"
                    : " known cases"
                  : " until reviewed"}
              </small>
            </dd>
          </div>
          <div>
            <dt>Known model cost</dt>
            <dd>
              {money(knownCost())}
              <small>
                {props.view.days.some((day) => day.incomplete) ? " + unknown" : " estimated"}
              </small>
            </dd>
          </div>
        </dl>
        <Show when={total("reviewed") > 0 && total("reviewed") < fewCases}>
          <p class="work-note" data-few-cases>
            Only {plural(total("reviewed"), "case")} reviewed so far — too few for a trend.
          </p>
        </Show>
        <Show when={total("operations") === 0 && total("observed") === 0}>
          <p class="work-note" data-no-work>
            No work settled in the last 28 days. Charts fill in as work settles.
          </p>
        </Show>
        <Show when={props.view.detailScope === "own" && props.view.scope !== "personal"}>
          <p class="work-note">
            Costs and operation counts are yours; review coverage reflects shared work.
          </p>
        </Show>
        <Show when={total("operations") || total("observed") || total("reviewed")}>
          <WorkChart days={props.view.days} />
        </Show>
      </SettingsCard>

      {/* Modals for deep inspection & methodology only */}
      <Show when={props.view.projectId}>
        <SettingsDialog
          open={methodOpen()}
          title="How reviews work"
          subtitle="Observations, judge calibration, and compared Skill updates."
          onClose={() => setMethodOpen(false)}
          footer={
            <button type="button" class="primary-button" onClick={() => setMethodOpen(false)}>
              Done
            </button>
          }
        >
          <p class="work-note">
            One batched review runs after 6 selected cases or 24 hours, sampling failed work with
            retained evidence and 1 in 5 completed operations. Opening this page never starts an AI
            call.
          </p>
          <p class="work-note" data-calibration={props.view.calibration.state}>
            {calibrationNote(props.view.calibration)}
          </p>
          <p class="work-note">
            Analysis grants no write authority. Approvals and Verification stay in force. Automatic
            Skill updates only edit enabled Planning Skills in this{" "}
            {props.view.scope === "personal" ? "personal context" : "Project"}; newer human edits
            always win.
          </p>
        </SettingsDialog>

        <SettingsDialog
          open={Boolean(evidenceProposal())}
          title={evidenceProposal()?.content.title ?? "Proposal evidence"}
          subtitle="Why this change, and how to check it"
          wide
          onClose={() => setEvidenceProposalId(undefined)}
          footer={
            <button
              type="button"
              class="primary-button"
              onClick={() => setEvidenceProposalId(undefined)}
            >
              Done
            </button>
          }
        >
          <Show when={evidenceProposal()}>
            {(proposal) => (
              <>
                <dl class="work-proposal-evidence">
                  <dt>Expected effect (unmeasured)</dt>
                  <dd>{proposal().content.expectedEffect}</dd>
                  <dt>Validation</dt>
                  <dd>{proposal().content.validation}</dd>
                  <dt>Source</dt>
                  <dd>
                    {proposal().content.caseIds.length}{" "}
                    {proposal().content.caseIds.length === 1 ? "case" : "cases"} ·{" "}
                    {proposal().content.evidenceIds.length} evidence references
                    <ul class="work-source-references">
                      <For each={proposal().content.caseIds}>
                        {(id) => (
                          <li>
                            <button
                              type="button"
                              class="text-button"
                              onClick={() => inspectSource(proposal().reviewId, id, "case")}
                            >
                              Case <code>{id}</code>
                            </button>
                          </li>
                        )}
                      </For>
                      <For each={proposal().content.evidenceIds}>
                        {(id) => (
                          <li>
                            <button
                              type="button"
                              class="text-button"
                              onClick={() => inspectSource(proposal().reviewId, id, "evidence")}
                            >
                              Evidence <code>{id}</code>
                            </button>
                          </li>
                        )}
                      </For>
                    </ul>
                  </dd>
                </dl>
                <Show when={proposal().private}>
                  <p class="work-note">
                    Creating a Ticket shares only the title, change, expected effect and validation.
                    Private chats and source packets stay private.
                  </p>
                </Show>
              </>
            )}
          </Show>
        </SettingsDialog>

        <SettingsDialog
          open={historyOpen()}
          title="Review history & evidence"
          subtitle="Matched text comparisons and retained review evidence packets."
          wide
          onClose={() => setHistoryOpen(false)}
          footer={
            <button type="button" class="primary-button" onClick={() => setHistoryOpen(false)}>
              Done
            </button>
          }
        >
          <LearningEvidenceDetails
            view={props.view}
            selectedReviewId={focusedReviewId()}
            selectedComparisonId={focusedComparisonId()}
          />
        </SettingsDialog>
      </Show>
    </section>
  );
}
