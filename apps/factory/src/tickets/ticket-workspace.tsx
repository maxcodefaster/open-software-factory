import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { DocumentEditor } from "../editor/client";
import type { ReviewActions } from "../review/panel";
import { documentChangedSinceImplementation } from "./ticket-document-notice";
import { TicketChapterNavigation } from "./ticket-planning";
import { createTicketWorkspaceActions } from "./ticket-workspace-actions";
import { createTicketDraft } from "./ticket-workspace-draft";
import {
  TicketDocumentHeader,
  TicketHistoricalDocument,
  TicketReviewSection,
  TicketSaveErrorBanner,
  TicketSpecificationSection,
  TicketTechnicalSection,
  TicketVersionHistoryDrawer,
} from "./ticket-workspace-sections";
import { createTicketEditorPopovers, TicketEditorPopovers } from "./ticket-workspace-slash";
import {
  canEditTicketSpecification,
  parseRequirement,
  type RichTextHandlerOptions,
  type RichTextHandlers,
  type TicketWorkspaceProps,
} from "./ticket-workspace-types";

export type { TicketWorkspaceProps } from "./client";

export function TicketWorkspace(props: TicketWorkspaceProps) {
  // A Ticket owns its editor and draft lifetime. Keying the item preserves the
  // same editor for server revisions, but never rebinds an old editor to another
  // Ticket. The item accessor also fences late work to its original Ticket.
  return (
    <For each={[props.current]} keyed={(current) => current.ticket.id}>
      {(current) => <TicketDocument {...props} current={current()} />}
    </For>
  );
}

function TicketDocument(props: TicketWorkspaceProps) {
  let documentElement: HTMLElement | undefined;
  const [chapterRoot, setChapterRoot] = createSignal<HTMLElement>();
  const [technicalEditing, setTechnicalEditing] = createSignal<() => boolean>();
  const technicalDirty = () => technicalEditing()?.() ?? false;
  const technical = createMemo(() => props.current.technicalDesigns?.[0]);
  const showTechnical = () => props.canDevelop && Boolean(technical());

  const [openReviewThreads, setOpenReviewThreads] = createSignal<number>();
  const [reviewActionSource, setReviewActionSource] =
    createSignal<() => ReviewActions | undefined>();
  const reviewActions = () => reviewActionSource()?.();
  const hasReviewView = () => Boolean(props.change && props.userID);
  const collapseSpecUnderReview = () =>
    hasReviewView() &&
    Boolean(
      props.feedbackID ||
        props.delivery?.reviewState ||
        props.delivery?.verificationState === "succeeded",
    );
  createEffect(
    () => [props.current.ticket.id, props.change?.id] as const,
    () => {
      setOpenReviewThreads(undefined);
    },
  );

  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [historyRevisionID, setHistoryRevisionID] = createSignal<string>();
  const [dismissedDocumentID, setDismissedDocumentID] = createSignal<string>();
  const [showAcceptance, setShowAcceptance] = createSignal(false);
  const [showNonGoals, setShowNonGoals] = createSignal(false);
  const acceptanceElements = new Map<number, HTMLElement>();
  const nonGoalElements = new Map<number, HTMLElement>();
  let pendingAcceptanceFocus: number | undefined;
  let pendingNonGoalFocus: number | undefined;

  function focusElementSmoothly(element: HTMLElement) {
    if (!element.isConnected) return;
    element.scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    element.focus();
  }

  function requestBlockFocus(
    elements: Map<number, HTMLElement>,
    index: number,
    setPending: (value: number | undefined) => void,
  ) {
    setPending(index);
    queueMicrotask(() => {
      const target = elements.get(index);
      if (!target?.isConnected) return;
      setPending(undefined);
      focusElementSmoothly(target);
    });
  }

  const registerBlockElement =
    (
      elements: Map<number, HTMLElement>,
      index: number,
      getPending: () => number | undefined,
      setPending: (value: number | undefined) => void,
    ) =>
    (element: HTMLElement) => {
      elements.set(index, element);
      if (getPending() === index && element.isConnected) {
        setPending(undefined);
        queueMicrotask(() => focusElementSmoothly(element));
      }
    };

  const canEditSpecification = () => canEditTicketSpecification(props.current.ticket);
  let resetPopovers = () => {};
  const draft = createTicketDraft({
    props,
    onResetPopovers: () => resetPopovers(),
  });

  const specificationVisible = () =>
    Boolean(canEditSpecification() || props.latestRevision || draft.proposal());

  const hasAcceptanceContent = () =>
    draft.acceptance().some((block) => block.value().trim().length > 0);
  const hasNonGoalContent = () => draft.nonGoals().some((block) => block.value().trim().length > 0);
  const latestRequirement = createMemo(
    () =>
      props.latestRequirement ??
      (props.latestRevision ? parseRequirement(props.latestRevision) : undefined),
  );
  const acceptanceVisible = () =>
    Boolean(
      hasAcceptanceContent() ||
        showAcceptance() ||
        draft.proposal()?.requirement.acceptanceCriteria.length ||
        latestRequirement()?.acceptanceCriteria.length,
    );
  const nonGoalsVisible = () =>
    Boolean(
      hasNonGoalContent() ||
        showNonGoals() ||
        draft.proposal()?.requirement.nonGoals.length ||
        latestRequirement()?.nonGoals.length,
    );
  const hasMultipleChapters = () => Boolean(showTechnical() || props.change || props.delivery);

  function openAcceptanceBlock(mode: "reveal" | "slash") {
    const wasVisible = acceptanceVisible();
    setShowAcceptance(true);
    const items = draft.acceptance();
    let targetIndex: number;
    if (!wasVisible) {
      targetIndex =
        items.length > 0 && !items[0]?.value().trim()
          ? 0
          : items.length
            ? items.length - 1
            : draft.appendAcceptance();
    } else if (mode === "slash") {
      targetIndex = draft.appendAcceptance();
    } else {
      targetIndex = items.length > 0 ? items.length - 1 : draft.appendAcceptance();
    }
    requestBlockFocus(acceptanceElements, targetIndex, (value) => {
      pendingAcceptanceFocus = value;
    });
  }

  function openNonGoalBlock(mode: "reveal" | "slash") {
    const wasVisible = nonGoalsVisible();
    setShowNonGoals(true);
    const items = draft.nonGoals();
    let targetIndex: number;
    if (!wasVisible) {
      targetIndex =
        items.length > 0 && !items[0]?.value().trim()
          ? 0
          : items.length
            ? items.length - 1
            : draft.appendNonGoal();
    } else if (mode === "slash") {
      targetIndex = draft.appendNonGoal();
    } else {
      targetIndex = items.length > 0 ? items.length - 1 : draft.appendNonGoal();
    }
    requestBlockFocus(nonGoalElements, targetIndex, (value) => {
      pendingNonGoalFocus = value;
    });
  }

  function cancelEditing() {
    draft.retainDraft();
    popovers.clearPopovers();
    queueMicrotask(() => documentElement?.focus());
  }

  const popovers = createTicketEditorPopovers({
    documentElement: () => documentElement,
    specificationVisible,
    canEdit: () => canEditSpecification() && !historicalRevision(),
    hasChanges: draft.hasChanges,
    onSaveChanges: () => void draft.saveChanges(),
    onCancelEditing: cancelEditing,
    onAppendAcceptance: () => openAcceptanceBlock("slash"),
    onAppendNonGoal: () => openNonGoalBlock("slash"),
  });
  resetPopovers = popovers.resetTicketPopovers;

  const actions = createTicketWorkspaceActions({
    props,
    proposal: draft.proposal,
    currentDocument: draft.currentDocument,
    hasChanges: draft.hasChanges,
    saving: draft.saving,
    technical,
    technicalDirty,
    openReviewThreads,
    reviewActions,
    onConfirmProposal: draft.confirmProposal,
  });

  const versions = () => [
    ...props.current.documentRevisions,
    ...props.current.revisions.filter(
      (revision) =>
        !props.current.documentRevisions.some(
          (document) =>
            document.requirementRevisionId === revision.id &&
            document.canonicalContent === revision.canonicalContent,
        ),
    ),
  ];
  const historicalRevision = () =>
    versions().find((revision) => revision.id === historyRevisionID());
  const implementationRevision = () =>
    props.current.revisions.find(
      (revision) =>
        revision.approvalId === props.change?.requirementApprovalId && revision.approvalId,
    );
  const documentNotice = () =>
    Boolean(props.change) &&
    documentChangedSinceImplementation(props.current.documentRevisions, implementationRevision()) &&
    draft.currentDocument()?.id !== dismissedDocumentID();

  function dismissDocumentNotice() {
    const id = draft.currentDocument()?.id;
    setDismissedDocumentID(id);
    try {
      if (id) sessionStorage.setItem(`document-notice:${props.current.ticket.id}`, id);
    } catch {
      // Dismissal still works for this view when browser storage is unavailable.
    }
  }

  createEffect(
    () => props.current.ticket.id,
    (ticketID, previousID) => {
      if (ticketID === previousID) return;
      setHistoryOpen(false);
      setHistoryRevisionID(undefined);
      setDismissedDocumentID(undefined);
      setShowAcceptance(false);
      setShowNonGoals(false);
      pendingAcceptanceFocus = undefined;
      pendingNonGoalFocus = undefined;
      acceptanceElements.clear();
      nonGoalElements.clear();
      try {
        setDismissedDocumentID(sessionStorage.getItem(`document-notice:${ticketID}`) ?? undefined);
      } catch {
        // Storage availability does not govern document access.
      }
    },
  );

  const canClarify = () => actions.canInterview() && !props.clarificationAction.status;
  const clarifyDisabled = () =>
    draft.hasChanges() || technicalDirty() || Boolean(props.planningBusy) || props.pending;
  function handleClarify() {
    if (props.canDevelop && props.onFullPlanning) props.onFullPlanning();
    else props.onInterview();
  }

  function closeHistory() {
    setHistoryOpen(false);
    setHistoryRevisionID(undefined);
  }

  function richTextHandlers(options: RichTextHandlerOptions): RichTextHandlers {
    return {
      onInput: (value: string, element: HTMLElement) => {
        if (!draft.ownsEditor()) return;
        // Autosave can acknowledge the previous draft while the field stays focused.
        // Every new edit must regain draft protection before a server revision arrives.
        draft.beginEditing();
        options.update(value);
        // Solid 2 commits signal writes at the microtask boundary. Persist the new
        // draft after that commit rather than reading the previous keystroke.
        onSettled(() => {
          if (!draft.ownsEditor()) return;
          draft.scheduleAutosave();
          if (options.slash) popovers.updateSlashMenu(element);
        });
      },
      onKeyDown: popovers.editorKeyDown,
      onSelection: popovers.updateSelectionToolbar,
      onEditor: (element: HTMLElement, handle: DocumentEditor) =>
        popovers.registerEditor(element, handle),
    };
  }

  return (
    <div class={`ticket-layout${historyOpen() ? " has-inspector" : ""}`}>
      <div
        class="ticket-editor-frame"
        onFocusIn={(event) => popovers.trackFocusedElement(event.target)}
      >
        <div class="ticket-workspace">
          <TicketHistoricalDocument
            revision={historicalRevision()}
            fallbackTitle={props.current.ticket.title}
            versions={versions()}
          />
          <article
            class={`ticket-document ticket-planning-document${props.change ? " has-review" : ""}`}
            hidden={Boolean(historicalRevision())}
            aria-label={draft.proposal() ? "Elaborated requirements" : "Ticket document"}
            ref={(element) => {
              documentElement = element;
              setChapterRoot(element);
            }}
            tabindex="-1"
          >
            <TicketDocumentHeader
              workspace={props}
              draft={draft}
              actions={actions}
              reviewActions={reviewActions()}
              openReviewThreads={openReviewThreads()}
              technical={technical()}
              technicalDirty={technicalDirty()}
              historyOpen={historyOpen()}
              documentNotice={documentNotice()}
              implementationRevision={implementationRevision()}
              richTextHandlers={richTextHandlers}
              onToggleHistory={() => (historyOpen() ? closeHistory() : setHistoryOpen(true))}
              onOpenCurrentHistory={() => {
                setHistoryOpen(true);
                setHistoryRevisionID(draft.currentDocument()?.id);
              }}
              onDismissDocumentNotice={dismissDocumentNotice}
            />

            <TicketSaveErrorBanner draft={draft} />

            <div class="ticket-reading-layout">
              <Show when={!collapseSpecUnderReview()}>
                <TicketChapterNavigation
                  root={chapterRoot()}
                  technical={showTechnical()}
                  validation={Boolean(props.canDevelop && technical())}
                  architecture={Boolean(props.canDevelop && technical()?.content.diagrams.length)}
                  review={hasReviewView()}
                />
              </Show>
              <div class="ticket-chapter-body">
                <TicketReviewSection
                  workspace={props}
                  onThreadCount={setOpenReviewThreads}
                  onActions={(read) => setReviewActionSource(() => read)}
                />
                <Show
                  when={collapseSpecUnderReview()}
                  fallback={
                    <>
                      <TicketSpecificationSection
                        workspace={props}
                        draft={draft}
                        canEditSpecification={canEditSpecification()}
                        specificationVisible={specificationVisible()}
                        showChapterHeading={hasMultipleChapters()}
                        acceptanceVisible={acceptanceVisible()}
                        nonGoalsVisible={nonGoalsVisible()}
                        canClarify={canClarify()}
                        clarifyDisabled={clarifyDisabled()}
                        onRevealAcceptance={() => openAcceptanceBlock("reveal")}
                        onRevealNonGoal={() => openNonGoalBlock("reveal")}
                        onInteractAcceptance={() => setShowAcceptance(true)}
                        onInteractNonGoal={() => setShowNonGoals(true)}
                        onClarify={handleClarify}
                        richTextHandlers={richTextHandlers}
                        onRegisterAcceptance={(index) =>
                          registerBlockElement(
                            acceptanceElements,
                            index,
                            () => pendingAcceptanceFocus,
                            (value) => {
                              pendingAcceptanceFocus = value;
                            },
                          )
                        }
                        onRegisterNonGoal={(index) =>
                          registerBlockElement(
                            nonGoalElements,
                            index,
                            () => pendingNonGoalFocus,
                            (value) => {
                              pendingNonGoalFocus = value;
                            },
                          )
                        }
                      />
                      <TicketTechnicalSection
                        workspace={props}
                        show={showTechnical()}
                        technical={technical()}
                        onEditing={(read) => setTechnicalEditing(() => read)}
                      />
                    </>
                  }
                >
                  <details class="ticket-spec-disclosure">
                    <summary>Specification &amp; technical notes</summary>
                    <div class="ticket-spec-disclosure-body">
                      <TicketSpecificationSection
                        workspace={props}
                        draft={draft}
                        canEditSpecification={canEditSpecification()}
                        specificationVisible={specificationVisible()}
                        showChapterHeading={false}
                        acceptanceVisible={acceptanceVisible()}
                        nonGoalsVisible={nonGoalsVisible()}
                        canClarify={canClarify()}
                        clarifyDisabled={clarifyDisabled()}
                        onRevealAcceptance={() => openAcceptanceBlock("reveal")}
                        onRevealNonGoal={() => openNonGoalBlock("reveal")}
                        onInteractAcceptance={() => setShowAcceptance(true)}
                        onInteractNonGoal={() => setShowNonGoals(true)}
                        onClarify={handleClarify}
                        richTextHandlers={richTextHandlers}
                        onRegisterAcceptance={(index) =>
                          registerBlockElement(
                            acceptanceElements,
                            index,
                            () => pendingAcceptanceFocus,
                            (value) => {
                              pendingAcceptanceFocus = value;
                            },
                          )
                        }
                        onRegisterNonGoal={(index) =>
                          registerBlockElement(
                            nonGoalElements,
                            index,
                            () => pendingNonGoalFocus,
                            (value) => {
                              pendingNonGoalFocus = value;
                            },
                          )
                        }
                      />
                      <TicketTechnicalSection
                        workspace={props}
                        show={showTechnical()}
                        technical={technical()}
                        onEditing={(read) => setTechnicalEditing(() => read)}
                      />
                    </div>
                  </details>
                </Show>
              </div>
            </div>
          </article>
        </div>

        <TicketEditorPopovers controller={popovers} />
      </div>
      <TicketVersionHistoryDrawer
        open={historyOpen()}
        documentElement={() => documentElement}
        selectedID={historyRevisionID()}
        versions={versions()}
        currentRevisionID={draft.currentDocument()?.id ?? props.latestRevision?.id}
        onSelect={setHistoryRevisionID}
        onClose={closeHistory}
      />
    </div>
  );
}
