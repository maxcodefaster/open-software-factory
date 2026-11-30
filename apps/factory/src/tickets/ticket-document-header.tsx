import { For, Match, Show, Switch } from "solid-js";
import type { TechnicalDesignRevision } from "../change/contracts";
import { type ReviewActions, ReviewThreadStatus } from "../review/panel";
import { sourceReviewURL } from "../source-review";
import { Feedback, SaveFeedback } from "../ui/feedback";
import { TicketActionBar } from "./ticket-action-bar";
import { TicketChecks } from "./ticket-checks";
import { resolveHeaderPlanningBadges } from "./ticket-header-planning-badges";
import { TicketSecondaryActions } from "./ticket-secondary-actions";
import {
  resolveTicketActivityNotice,
  resolveTicketChecksFlags,
  resolveTicketProgressBanner,
  resolveTicketSaveFeedback,
  resolveTicketTechnicalBadge,
} from "./ticket-section-state";
import { effectiveOpenReviewThreads } from "./ticket-state-helpers";
import type { TicketWorkspaceActionsController } from "./ticket-workspace-actions";
import type { TicketDraftController } from "./ticket-workspace-draft";
import { RichTextSurface } from "./ticket-workspace-slash";
import type {
  RequirementRevisionView,
  RichTextHandlerOptions,
  RichTextHandlers,
  TicketWorkspaceProps,
} from "./ticket-workspace-types";

type WorkflowStepState = "done" | "current" | "upcoming";
type WorkflowStep = {
  id: "plan" | "build" | "review" | "delivered";
  label: string;
  state: WorkflowStepState;
  complete?: boolean;
};

const WORKFLOW_STEPS = [
  { id: "plan", label: "Plan" },
  { id: "build", label: "Build" },
  { id: "review", label: "Review" },
  { id: "delivered", label: "Delivered" },
] as const;

function resolveTicketWorkflowSteps(options: {
  workspace: TicketWorkspaceProps;
  implementationBusy: boolean;
}): readonly WorkflowStep[] | undefined {
  const { workspace, implementationBusy } = options;
  const ticket = workspace.current.ticket;
  if (ticket.trashedAt || ticket.convertedToEpicId || ticket.state === "cancelled") {
    return undefined;
  }
  const change = workspace.change;
  if (change?.state === "cancelled") {
    return undefined;
  }
  if (change?.state === "delivered" || ticket.state === "done") {
    return WORKFLOW_STEPS.map((step, index) => ({
      ...step,
      state: index === 3 ? "current" : "done",
      complete: true,
    }));
  }
  let currentIndex = 0;
  if (change?.state === "delivering") {
    currentIndex = 3;
  } else if (change) {
    const correcting = ["pending", "dispatching", "running"].includes(
      workspace.delivery?.correctionState ?? "",
    );
    const inBuild =
      implementationBusy ||
      Boolean(workspace.codingPause) ||
      correcting ||
      change.implementationState !== "committed";
    currentIndex = inBuild ? 1 : 2;
  }
  return WORKFLOW_STEPS.map((step, index) => ({
    ...step,
    state: index < currentIndex ? "done" : index === currentIndex ? "current" : "upcoming",
  }));
}

export function TicketDocumentHeader(props: {
  workspace: TicketWorkspaceProps;
  draft: TicketDraftController;
  actions: TicketWorkspaceActionsController;
  reviewActions: ReviewActions | undefined;
  openReviewThreads: number | undefined;
  technical: TechnicalDesignRevision | undefined;
  technicalDirty: boolean;
  historyOpen: boolean;
  technicalOpen: boolean;
  documentNotice: boolean;
  implementationRevision: RequirementRevisionView | undefined;
  richTextHandlers: (options: RichTextHandlerOptions) => RichTextHandlers;
  onToggleHistory: () => void;
  onToggleTechnical: () => void;
  onOpenCurrentHistory: () => void;
  onDismissDocumentNotice: () => void;
}) {
  const openThreads = () =>
    effectiveOpenReviewThreads(
      props.openReviewThreads,
      props.workspace.delivery?.openReviewThreads,
    );
  const technicalBadge = () =>
    resolveTicketTechnicalBadge({
      workspace: props.workspace,
      hasProposal: Boolean(props.draft.proposal()),
      technical: props.technical,
      technicalDirty: props.technicalDirty,
    });
  const saveFeedback = () =>
    resolveTicketSaveFeedback({
      hasProposal: Boolean(props.draft.proposal()),
      editing: props.draft.editing(),
      hasChanges: props.draft.hasChanges(),
      saving: props.draft.saving(),
      editorError: props.draft.editorError(),
      savedDocument: props.draft.savedDocument(),
    });
  const activityNotice = () => resolveTicketActivityNotice(props.workspace);
  const progressBanner = () =>
    resolveTicketProgressBanner({
      workspace: props.workspace,
      hasProposal: Boolean(props.draft.proposal()),
      technicalDirty: props.technicalDirty,
      requirementsIncomplete: props.actions.requirementsIncomplete(),
      incompleteReason: props.actions.incompleteReason,
      description: props.draft.description(),
      summary: props.draft.summary(),
      implementationBusy: props.actions.implementationBusy(),
      implementationPreparing: props.actions.implementationPreparing(),
      openThreads: openThreads(),
    });
  const checksFlags = () =>
    resolveTicketChecksFlags({
      workspace: props.workspace,
      implementationBusy: props.actions.implementationBusy(),
      implementationPreparing: props.actions.implementationPreparing(),
    });
  const planningBadges = () =>
    resolveHeaderPlanningBadges({
      technicalBadge: technicalBadge(),
      hasChange: Boolean(props.workspace.change),
      hasProposal: Boolean(props.draft.proposal()),
      technicalPlanningPending: Boolean(props.workspace.current.technicalPlanningPending),
      planningBusy: Boolean(props.workspace.planningBusy),
      canInterview: props.actions.canInterview(),
      clarificationAction: props.workspace.clarificationAction,
    });
  const visibleTechnicalBadge = () => planningBadges().technicalBadge;
  const visibleClarificationStatus = () => planningBadges().clarificationStatus;
  const standardSaveFeedback = () => {
    const feedback = saveFeedback();
    return feedback.kind === "standard" ? feedback.state : undefined;
  };
  const visibleProgressBanner = () => {
    const banner = progressBanner();
    return banner.kind === "hidden" ? undefined : banner;
  };
  const codingPausedMessage = () => {
    const notice = activityNotice();
    if (notice.kind !== "coding-paused") return undefined;
    return notice.reason === "accounting-incomplete"
      ? "Coding paused because consumption or pricing is incomplete."
      : "Coding paused at its allowance.";
  };
  const progressBannerActionable = (kind: string) =>
    kind === "blocked" ||
    kind === "technical-dirty" ||
    kind === "proposal-review" ||
    kind === "incomplete";
  const actionableProgressBanner = () => {
    const banner = visibleProgressBanner();
    if (!banner) return undefined;
    if (progressBannerActionable(banner.kind)) return banner;
    if (banner.hasActionReasonId && !props.actions.visibleDisabledReason()) return banner;
    return undefined;
  };
  const workflowSteps = () =>
    resolveTicketWorkflowSteps({
      workspace: props.workspace,
      implementationBusy: props.actions.implementationBusy(),
    });
  const hasSecondaryMenu = () =>
    Boolean(
      !props.workspace.current.ticket.convertedToEpicId ||
        props.workspace.current.revisions.length ||
        props.workspace.current.documentRevisions.length,
    );
  const hasActions = () => props.actions.headerActions().length > 0;
  const hasFlowStatus = () =>
    Boolean(
      props.workspace.change ||
        visibleTechnicalBadge() ||
        props.draft.proposal() ||
        visibleClarificationStatus(),
    );

  return (
    <header class="ticket-document-heading">
      <div class="ticket-status-row">
        <div class="ticket-eyebrow-bar">
          <div class="ticket-eyebrow-left">
            <span class="ticket-meta-ref">{props.workspace.ticketReference}</span>
            <span class="ticket-eyebrow-sep" aria-hidden="true">
              ·
            </span>
            <Show
              when={workflowSteps()}
              fallback={
                <span class="ticket-eyebrow-status">{props.actions.effectiveStatus()}</span>
              }
            >
              {(steps) => (
                <ol class="ticket-workflow-steps" aria-label="Ticket workflow">
                  <For each={steps()} keyed={(step) => step.id}>
                    {(step) => (
                      <li
                        class="ticket-workflow-step"
                        data-state={step().state}
                        data-complete={step().complete ? "true" : undefined}
                        aria-current={step().state === "current" ? "step" : undefined}
                      >
                        <span class="ticket-workflow-mark" aria-hidden="true">
                          {step().state === "done" || step().complete ? "✓" : ""}
                        </span>
                        <span>{step().label}</span>
                      </li>
                    )}
                  </For>
                </ol>
              )}
            </Show>
          </div>
          <div class="ticket-eyebrow-right">
            <Switch>
              <Match when={saveFeedback().kind === "proposal-private"}>
                <Feedback
                  class="save-feedback"
                  state="idle"
                  message="Proposal edits are private until you confirm."
                />
              </Match>
              <Match when={standardSaveFeedback()}>
                {(state) => <SaveFeedback state={state()} />}
              </Match>
            </Switch>
            <Show when={hasSecondaryMenu()}>
              <TicketSecondaryActions
                people={props.workspace.people}
                compactActions={props.actions.compactActions()}
                onReloadReview={props.reviewActions?.reload}
                requestDetails={
                  props.draft.separateSummary() ? (
                    <RichTextSurface
                      attachmentScopeKey={`ticket:${props.workspace.current.ticket.id}:description`}
                      value={props.draft.description()}
                      label="Request details"
                      field="description"
                      editable={props.actions.canEditSpecification()}
                      placeholder="Add planning context"
                      class="ticket-inline-description markdown-body"
                      {...props.richTextHandlers({
                        slash: true,
                        update: props.draft.updateDescription,
                      })}
                    />
                  ) : undefined
                }
                reviewSourceURL={
                  props.workspace.canDevelop
                    ? sourceReviewURL(props.workspace.delivery?.pullRequestUrl)
                    : undefined
                }
                onRetryReview={
                  !props.workspace.current.ticket.trashedAt &&
                  props.workspace.change &&
                  props.workspace.onRetryReview &&
                  ["incomplete", "failed", "stopped", "passed", "changes-requested"].includes(
                    props.workspace.delivery?.reviewState ?? "",
                  )
                    ? () =>
                        props.workspace.change &&
                        props.workspace.onRetryReview?.(props.workspace.change.id)
                    : undefined
                }
                technicalAvailable={Boolean(props.workspace.canDevelop && props.technical)}
                technicalOpen={props.technicalOpen}
                onTechnicalNotes={props.onToggleTechnical}
                converted={Boolean(props.workspace.current.ticket.convertedToEpicId)}
                epics={props.workspace.epics}
                epicID={props.workspace.current.ticket.epicId}
                pending={props.workspace.pending || Boolean(props.workspace.dependencies.pending)}
                pullRequestUrl={props.workspace.delivery?.pullRequestUrl}
                failure={props.workspace.change?.failure}
                cleanupError={props.workspace.delivery?.cleanupError}
                canStop={props.actions.implementationBusy()}
                onAssignEpic={props.workspace.onAssignEpic}
                onStop={props.workspace.onStopImplementation}
                dependencies={{
                  candidates: props.workspace.dependencies.candidates,
                  admitted: props.workspace.dependencies.admitted,
                  onAdd: props.workspace.dependencies.onAdd,
                }}
                trashed={Boolean(props.workspace.current.ticket.trashedAt)}
                onTrash={props.workspace.onTrash}
                historyAvailable={Boolean(
                  props.workspace.current.revisions.length ||
                    props.workspace.current.documentRevisions.length,
                )}
                historyOpen={props.historyOpen}
                onHistory={props.onToggleHistory}
              />
            </Show>
          </div>
        </div>
        <div class="ticket-title-row">
          <RichTextSurface
            value={props.draft.title()}
            label="Ticket title"
            field="title"
            editable={props.actions.canEditSpecification()}
            plain={true}
            placeholder="Untitled ticket"
            class="ticket-inline-title"
            {...props.richTextHandlers({ update: props.draft.setTitle })}
          />
        </div>
        <Show when={hasActions() || hasFlowStatus()}>
          <div class="ticket-flow-bar">
            <Show when={hasActions()}>
              <TicketActionBar
                actions={props.actions.headerActions()}
                collapsible={hasSecondaryMenu()}
              />
            </Show>
            <Show when={hasFlowStatus()}>
              <div class="ticket-flow-status ticket-status-context">
                <Show when={props.workspace.change && !props.workspace.userID}>
                  <TicketChecks
                    details={props.workspace.delivery}
                    fallback={props.actions.effectiveStatus()}
                    {...checksFlags()}
                  />
                </Show>
                <Show when={props.workspace.change && (openThreads() ?? 0) > 0}>
                  <ReviewThreadStatus count={openThreads() ?? 0} />
                </Show>
                <Show when={!props.workspace.change && visibleTechnicalBadge()}>
                  {(badge) => (
                    <span class="ticket-meta-accent" role={badge().live ? "status" : undefined}>
                      {badge().label}
                    </span>
                  )}
                </Show>
                <Show when={!props.workspace.change && props.draft.proposal()}>
                  <span class="ticket-meta-accent">Review proposal</span>
                </Show>
                <Show when={!props.workspace.change && visibleClarificationStatus()}>
                  {(label) => (
                    <span class="clarification-status" role="status">
                      {label()}
                    </span>
                  )}
                </Show>
              </div>
            </Show>
          </div>
        </Show>
        <Show when={actionableProgressBanner()}>
          {(banner) => (
            <p
              class="ticket-progress"
              data-actionable={progressBannerActionable(banner().kind) ? "true" : undefined}
              role="status"
              aria-label="Ticket progress"
            >
              <span id={banner().hasActionReasonId ? "ticket-action-reason" : undefined}>
                {banner().message}
              </span>
            </p>
          )}
        </Show>
        <Show
          when={
            !actionableProgressBanner()?.hasActionReasonId &&
            props.actions.canImplement() &&
            !props.workspace.codingOptionsOpen &&
            props.actions.visibleDisabledReason()
          }
        >
          {(reason) => (
            <p class="ticket-progress" id="ticket-action-reason" data-actionable="true">
              {reason()}
            </p>
          )}
        </Show>
        <Show
          when={
            !props.workspace.current.ticket.trashedAt &&
            props.reviewActions?.revision &&
            (openThreads() ?? 0) > (props.reviewActions.revision.count ?? 0)
          }
        >
          <p class="ticket-progress">
            Comments and Threads awaiting recheck are excluded from the revision.
          </p>
        </Show>
        <Show when={props.workspace.current.proposal && !props.draft.proposal()}>
          <span class="ticket-document-notice" role="status">
            The Ticket changed. Your current text is kept; clarify again for a new proposal.
          </span>
        </Show>
      </div>
      <Switch>
        <Match when={activityNotice().kind === "compute-wait"}>
          <p class="agent-activity-notice" role="status">
            Waiting for execution capacity. Work starts automatically when space is available.
            Source editing remains available.
          </p>
        </Match>
        <Match when={codingPausedMessage()}>
          {(message) => (
            <div class="agent-activity-notice coding-pause-notice" role="status">
              <span>{message()} Existing code is retained.</span>
            </div>
          )}
        </Match>
      </Switch>
      <Show when={props.workspace.current.origin}>
        {(origin) => (
          <button
            type="button"
            class="ticket-related-link"
            onClick={() => props.workspace.onOpenTicket(origin().id)}
          >
            Follow-up to {origin().title}
          </button>
        )}
      </Show>
      <For each={props.workspace.current.followUps}>
        {(ticket) => (
          <button
            type="button"
            class="ticket-related-link"
            onClick={() => props.workspace.onOpenTicket(ticket.id)}
          >
            {ticket.title}
          </button>
        )}
      </For>
      <Show when={props.documentNotice}>
        <div class="ticket-document-notice" role="status">
          <button type="button" onClick={props.onOpenCurrentHistory}>
            Document updated since implementation
          </button>
          <button
            type="button"
            class="bare-icon"
            aria-label="Dismiss document update"
            title="Dismiss document update"
            onClick={props.onDismissDocumentNotice}
          >
            ×
          </button>
        </div>
      </Show>
      <Show
        when={
          props.workspace.change &&
          props.implementationRevision?.approvedAt &&
          props.actions.canEditSpecification() &&
          props.draft.editing()
        }
      >
        <p class="ticket-document-revision-note">
          Edits save as a new revision. Implementation keeps the requirements you approved.
        </p>
      </Show>
    </header>
  );
}
