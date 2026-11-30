import { type Accessor, createSignal, Match, Show, Switch } from "solid-js";
import type { TechnicalDesignRevision } from "../change/contracts";
import { Icon } from "../icon";
import { ChangeGuide } from "../review/change-guide";
import { type ReviewActions, ReviewPanel } from "../review/panel";
import { RequirementDocument } from "./requirement-document";
import { TicketDependencies } from "./ticket-dependencies";
import { TechnicalDesignSections } from "./ticket-planning";
import { resolveTicketSaveError } from "./ticket-section-state";
import type { TicketDraftController } from "./ticket-workspace-draft";
import { RichTextSurface } from "./ticket-workspace-slash";
import {
  parseRequirement,
  type RequirementRevisionView,
  type RichTextHandlerOptions,
  type RichTextHandlers,
  type TicketWorkspaceProps,
} from "./ticket-workspace-types";
import { VersionHistory } from "./version-history";

export { TicketDocumentHeader } from "./ticket-document-header";

export function TicketHistoricalDocument(props: {
  revision: RequirementRevisionView | undefined;
  fallbackTitle: string;
  versions: readonly RequirementRevisionView[];
}) {
  return (
    <Show when={props.revision}>
      {(revision) => (
        <RequirementDocument
          title={revision().title ?? props.fallbackTitle}
          description={revision().description}
          content={parseRequirement(revision())}
          ordinal={props.versions.length - props.versions.indexOf(revision())}
        />
      )}
    </Show>
  );
}

export function TicketSaveErrorBanner(props: { draft: TicketDraftController }) {
  const visibleError = () => {
    const state = resolveTicketSaveError({
      editorError: props.draft.editorError(),
      conflict: props.draft.conflict(),
      saving: props.draft.saving(),
      hasChanges: props.draft.hasChanges(),
      hasProposal: Boolean(props.draft.proposal()),
      title: props.draft.title(),
    });
    return state.kind === "hidden" ? undefined : state;
  };
  return (
    <Show when={visibleError()}>
      {(state) => (
        <div class="ticket-save-error" role="alert">
          <p class="inline-error">{state().message}</p>
          <div class="control-actions">
            <Switch>
              <Match when={state().kind === "conflict"}>
                <button
                  type="button"
                  class="quiet-button"
                  disabled={props.draft.saving()}
                  onClick={props.draft.useSavedVersion}
                >
                  Discard my changes
                </button>
                <button
                  type="button"
                  class="primary-button"
                  disabled={props.draft.saving()}
                  onClick={props.draft.keepMyDraft}
                >
                  Save my version as a new revision
                </button>
              </Match>
              <Match when={state().kind === "retryable"}>
                <button
                  type="button"
                  class="quiet-button"
                  disabled={props.draft.saving()}
                  onClick={() => void props.draft.saveChanges()}
                >
                  Retry save
                </button>
              </Match>
            </Switch>
          </div>
        </div>
      )}
    </Show>
  );
}

export function TicketReviewSection(props: {
  workspace: TicketWorkspaceProps;
  onThreadCount: (count: number) => void;
  onActions: (read: Accessor<ReviewActions | undefined> | undefined) => void;
}) {
  return (
    <Show
      when={
        props.workspace.change && props.workspace.userID
          ? { change: props.workspace.change, userID: props.workspace.userID }
          : undefined
      }
    >
      {(context) => (
        <section
          id="ticket-review"
          class="ticket-chapter"
          aria-label="Implementation review"
          tabindex="-1"
        >
          <h2 class="sr-only">Implementation review</h2>
          <ChangeGuide
            delivery={props.workspace.delivery}
            requirement={props.workspace.latestRequirement}
          />
          <ReviewPanel
            projectID={props.workspace.projectID}
            feedbackID={props.workspace.feedbackID}
            changeID={context().change.id}
            userID={context().userID}
            canDevelop={props.workspace.canDevelop}
            readOnly={["delivering", "delivered", "cancelled"].includes(context().change.state)}
            active={props.workspace.active}
            onThreadCount={props.onThreadCount}
            onActions={props.onActions}
            onOpenPreview={props.workspace.onOpenPreview}
            livePreview={props.workspace.livePreview}
          />
        </section>
      )}
    </Show>
  );
}

export function TicketSpecificationSection(props: {
  workspace: TicketWorkspaceProps;
  draft: TicketDraftController;
  canEditSpecification: boolean;
  specificationVisible: boolean;
  showChapterHeading: boolean;
  clampedUnderReview?: boolean | undefined;
  canClarify: boolean;
  clarifyDisabled: boolean;
  onInsertAcceptance: () => void;
  onInsertNonGoal: () => void;
  onClarify: () => void;
  onRegisterBody?: ((element: HTMLElement) => void) | undefined;
  richTextHandlers: (options: RichTextHandlerOptions) => RichTextHandlers;
}) {
  const [expandedInReview, setExpandedInReview] = createSignal(false);
  const bodyText = () => props.draft.bodyMarkdown();
  const isLongBody = () => {
    const text = bodyText().trim();
    if (!text) return false;
    return text.length > 320 || text.split("\n").length > 6;
  };
  const showClamped = () =>
    Boolean(props.clampedUnderReview && !expandedInReview() && isLongBody());
  const showCanvasSuggestions = () =>
    props.canEditSpecification &&
    !bodyText().trim() &&
    !props.workspace.change &&
    !props.workspace.delivery &&
    !props.draft.proposal() &&
    !props.workspace.current.technicalDesigns?.length;
  const isOpenCanvas = () => !props.showChapterHeading;

  return (
    <section
      id="ticket-product"
      tabindex="-1"
      class={`ticket-requirements ticket-chapter${props.workspace.change ? " is-review-context" : ""}${isOpenCanvas() ? " is-open-canvas" : ""}${showClamped() ? " is-clamped" : ""}`}
      aria-label="Ticket requirements"
    >
      <Show when={props.showChapterHeading}>
        <div class="ticket-chapter-heading">
          <h2>Product</h2>
        </div>
      </Show>
      <div class="ticket-requirements-intro">
        <div class={`ticket-body-clamp-wrap${showClamped() ? " is-clamped" : ""}`}>
          <RichTextSurface
            attachmentScopeKey={`ticket:${props.workspace.current.ticket.id}:summary`}
            value={bodyText()}
            label={props.draft.separateSummary() ? "Specification summary" : "Ticket description"}
            field="summary"
            editable={props.canEditSpecification}
            placeholder="Write freely, paste screenshots, or type / for blocks…"
            class="ticket-inline-description ticket-specification-summary markdown-body"
            {...(props.onRegisterBody ? { onElement: props.onRegisterBody } : {})}
            {...props.richTextHandlers({
              slash: true,
              update: (value) => props.draft.updateUnifiedMarkdown(value),
            })}
          />
          <Show when={showClamped()}>
            <div class="ticket-body-clamp-fade" aria-hidden="true" />
          </Show>
        </div>
        <Show when={props.clampedUnderReview && isLongBody()}>
          <button
            type="button"
            class="ticket-body-clamp-toggle"
            aria-expanded={expandedInReview() ? "true" : "false"}
            onClick={() => setExpandedInReview((open) => !open)}
          >
            {expandedInReview() ? "Show less" : "Show more"}
          </button>
        </Show>
        <Show when={showCanvasSuggestions()}>
          <div class="ticket-canvas-suggestions">
            <button
              type="button"
              class="workspace-action ticket-canvas-suggestion"
              onClick={props.onInsertAcceptance}
            >
              <Icon name="plus" />
              <span>Acceptance criteria</span>
            </button>
            <button
              type="button"
              class="workspace-action ticket-canvas-suggestion"
              onClick={props.onInsertNonGoal}
            >
              <Icon name="plus" />
              <span>Out of scope</span>
            </button>
            <Show when={props.canClarify}>
              <button
                type="button"
                class="workspace-action ticket-canvas-suggestion"
                disabled={props.clarifyDisabled}
                onClick={props.onClarify}
              >
                <Icon name="agent" />
                <span>Clarify with Factory</span>
              </button>
            </Show>
          </div>
        </Show>
      </div>

      <TicketDependencies
        prerequisites={props.workspace.dependencies.prerequisites}
        pending={props.workspace.pending || Boolean(props.workspace.dependencies.pending)}
        onOpen={props.workspace.dependencies.onOpen}
        onRemove={props.workspace.dependencies.onRemove}
      />
    </section>
  );
}

export function TicketTechnicalSection(props: {
  workspace: TicketWorkspaceProps;
  show: boolean;
  technical: TechnicalDesignRevision | undefined;
  onEditing: (read: () => boolean) => void;
}) {
  return (
    <Show when={props.show}>
      <Show when={props.technical}>
        {(revision) => (
          <TechnicalDesignSections
            revision={revision()}
            productRevisionID={props.workspace.latestRevision?.id}
            editable={!props.workspace.change && !props.workspace.latestRevision?.approvalId}
            storageKey={`${props.workspace.storageKey}:technical`}
            busy={props.workspace.pending || Boolean(props.workspace.planningBusy)}
            onPlan={props.workspace.onTechnicalPlanning}
            onSave={props.workspace.onSaveTechnicalDesign}
            onEditing={props.onEditing}
          />
        )}
      </Show>
      <Show
        when={!props.workspace.planningBusy && props.workspace.current.technicalPlanningPending}
      >
        <p role="status">
          Technical Planning is not complete. Continue in the Assistant or explicitly replan.
        </p>
      </Show>
    </Show>
  );
}

export function TicketVersionHistoryDrawer(props: {
  open: boolean;
  documentElement: () => HTMLElement | undefined;
  selectedID: string | undefined;
  versions: readonly RequirementRevisionView[];
  currentRevisionID: string | undefined;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Show when={props.open}>
      <VersionHistory
        opener={
          props
            .documentElement()
            ?.querySelector<HTMLButtonElement>('button[aria-label="Ticket actions"]') ?? undefined
        }
        label="Specification history"
        selectedID={props.selectedID}
        versions={props.versions.map((revision) => ({
          id: revision.id,
          label: `Version ${props.versions.length - props.versions.indexOf(revision)}`,
          author: revision.author ?? undefined,
          createdAt: revision.createdAt,
          state: `${revision.id === props.currentRevisionID ? "Current · " : "Earlier · "}${revision.approvalId ? "Implementation scope" : revision.authorKind === "ai" ? "AI elaboration" : "Human edit"}`,
        }))}
        onSelect={props.onSelect}
        onClose={props.onClose}
      />
    </Show>
  );
}

export function TicketTechnicalNotesDrawer(props: {
  open: boolean;
  workspace: TicketWorkspaceProps;
  technical: TechnicalDesignRevision | undefined;
  onEditing: (read: () => boolean) => void;
  onClose: () => void;
}) {
  return (
    <Show when={props.open && props.technical}>
      <aside class="ticket-technical-drawer" aria-label="Technical notes">
        <header class="ticket-technical-drawer-header">
          <strong>Technical notes</strong>
          <button
            type="button"
            class="bare-icon"
            aria-label="Close technical notes"
            onClick={props.onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        <div class="ticket-technical-drawer-body">
          <TicketTechnicalSection
            workspace={props.workspace}
            show={true}
            technical={props.technical}
            onEditing={props.onEditing}
          />
        </div>
      </aside>
    </Show>
  );
}
