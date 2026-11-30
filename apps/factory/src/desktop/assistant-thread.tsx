import { createMemo, For, Show } from "solid-js";
import { z } from "zod";
import { requirementContentInput } from "#requirement-domain/content";
import { buildAgentActivityStopped, buildAgentEmptyMessage } from "../agent-view-state";
import { followConversation } from "../assistant-interaction";
import {
  ChangeAgentActivityGroup,
  ChangeAgentMessage,
  ConversationEntryCard,
} from "../conversation-components";
import type { SpecProposalSnapshot } from "../conversation-proposal-diff";
import { markdownHTML } from "../editor/client";
import { Icon } from "../icon";
import { repositoryLink } from "../knowledge/source-link";
import type { ConversationView } from "../project-agent/contracts";
import type { AssistantPanelModel, InterviewReplyTarget } from "./assistant-panel-model";
import { resolveTimelineItemChapter, type TicketNarrativeStage } from "./desktop-space-state";
import { OrchestratorActionCards } from "./orchestrator-chrome";
import {
  extractReferencedTickets,
  OrchestratorPulseWelcome,
  OrchestratorTicketCardRow,
} from "./orchestrator-objects";
import { ticketReference } from "../projects/ticket-content";

const ticketProposalSchema = z.object({
  title: z.string().max(200),
  description: z.string().max(10_000),
});

function autoTransitionMilestoneLabel(
  entry: ConversationView["entries"][number],
): string | undefined {
  if (entry.kind !== "user-message" || entry.actor !== "user") return undefined;
  const text = entry.body.trim();
  if (text.startsWith("Plan this Ticket:")) return "Planning started";
  if (
    text.startsWith("Prepare the technical design for the saved product specification") ||
    text.startsWith("Prepare the technical design for the confirmed product specification")
  )
    return "Technical design started";
  if (text === "Start a requirements interview for this Ticket.") return "Clarification started";
  return undefined;
}

function reviewRequirements(
  model: AssistantPanelModel,
  entry: ConversationView["entries"][number],
) {
  const epic = model.epicProposals()[entry.id];
  if (epic) {
    const ticketID = model.assistantTicketID();
    model.openWorkspaceTab({
      id: `epic-proposal:${entry.id}`,
      view: "epic-proposal",
      label: epic.epic.title,
      proposalID: entry.id,
      ...(ticketID ? { ticketID } : {}),
    });
    model.setAgentOpen(false);
    return;
  }
  const ticketID = model.assistantTicketID();
  if (ticketID) {
    model.selectTicket(ticketID);
    return;
  }
  const ticket = ticketProposalSchema.safeParse(entry.payload["ticket"]);
  const requirement = requirementContentInput.safeParse(entry.payload["requirement"]);
  if (!ticket.success || !requirement.success) return;
  const description = [
    ticket.data.description,
    requirement.data.summary,
    "## Acceptance criteria",
    ...requirement.data.acceptanceCriteria.map((value) => `- [ ] ${value}`),
    ...(requirement.data.nonGoals.length
      ? ["## Out of scope", ...requirement.data.nonGoals.map((value) => `- ${value}`)]
      : []),
  ].join("\n\n");
  if (description.length > 10_000) {
    model.setError("This proposal is too long for a Ticket draft. Ask for a more concise version.");
    return;
  }
  model.openTicketDraft({
    id: entry.id,
    title: ticket.data.title,
    description,
  });
}

function openCitation(
  model: AssistantPanelModel,
  citation: {
    source: "ticket" | "epic" | "knowledge" | "code" | "attachment";
    id: string;
    commitSha?: string | undefined;
    path?: string | undefined;
  },
) {
  const { source, id, commitSha, path } = citation;
  if (source === "ticket") {
    const ticket = model.ticketList().find((candidate) => candidate.id === id);
    if (ticket) model.selectTicket(id);
  } else if (source === "epic") {
    model.setSelectedEpicID(id);
  } else if (source === "attachment") {
    window.open(`/api/attachments/${encodeURIComponent(id)}`, "_blank", "noopener,noreferrer");
  } else if (source === "code") {
    const repository = model.browserRepository();
    const link =
      repository && commitSha && path ? repositoryLink(repository, commitSha, path) : undefined;
    if (link) window.open(link, "_blank", "noopener,noreferrer");
  } else {
    model.selectKnowledgePage(id);
    void model.openKnowledge(false);
  }
}

function replyProgressLabel(model: AssistantPanelModel) {
  const progress = model.conversation()?.turn?.progress;
  if (!progress) return "Preparing a response…";
  const label = {
    guidance: "Loading Project guidance…",
    thinking: "Preparing a response…",
    searching: "Searching the Project…",
    reading: "Reading Project sources…",
    validating: "Checking the response…",
  }[progress.phase];
  return `${label}${progress.completedLookups ? ` · ${progress.completedLookups} research steps completed` : ""}`;
}

export function AssistantThread(props: {
  model: AssistantPanelModel;
  onRequestCustomReply?: (target: InterviewReplyTarget) => void;
}) {
  const reviewTicketID = () => {
    const next = props.model.nextInboxItem?.();
    return next && next.target === "review" && next.ticketId ? next.ticketId : undefined;
  };

  const chapteredItems = createMemo(() => {
    const items = props.model.visibleConversation();
    const isTicket = Boolean(props.model.assistantTicketID());
    let lastChapter: TicketNarrativeStage | undefined;
    let seenImplementation = false;
    return items.map((item, idx) => {
      const chapter = isTicket
        ? resolveTimelineItemChapter(
            item.kind === "conversation"
              ? { kind: "conversation", entry: item.entry }
              : { kind: item.kind },
            seenImplementation,
          )
        : undefined;
      if (chapter === "Implementation") seenImplementation = true;
      const divider = chapter && chapter !== lastChapter ? chapter : undefined;
      if (chapter) lastChapter = chapter;
      const prev = idx > 0 ? items[idx - 1] : undefined;
      const grouped =
        !divider &&
        item.kind === "conversation" &&
        prev?.kind === "conversation" &&
        prev.entry.actor === item.entry.actor &&
        prev.entry.kind !== "question" &&
        item.entry.kind !== "question" &&
        item.entry.kind !== "mode-change";
      return { item, divider, grouped };
    });
  });

  const previousRequirementByEntryID = createMemo(() => {
    const map = new Map<string, SpecProposalSnapshot>();
    let prior: SpecProposalSnapshot | undefined;
    for (const entryItem of chapteredItems()) {
      if (entryItem.item.kind !== "conversation") continue;
      const entry = entryItem.item.entry;
      if (entry.kind !== "requirement" || entry.payload["epicProposal"]) continue;
      const parsed = requirementContentInput.safeParse(entry.payload["requirement"]);
      if (!parsed.success) continue;
      const ticketParsed = ticketProposalSchema.safeParse(entry.payload["ticket"]);
      const snapshot: SpecProposalSnapshot = {
        title: ticketParsed.success ? ticketParsed.data.title : undefined,
        summary: parsed.data.summary,
        acceptanceCriteria: parsed.data.acceptanceCriteria,
      };
      if (prior) {
        map.set(entry.id, prior);
      }
      prior = snapshot;
    }
    return map;
  });

  return (
    <div
      class="agent-messages conversation-history"
      aria-live="polite"
      ref={(element) => {
        props.model.conversationScroll?.dispose();
        props.model.conversationScroll = followConversation(element);
      }}
    >
      <Show
        when={
          !props.model.assistantTicketID() &&
          chapteredItems().length === 0 &&
          !props.model.streamedAnswer() &&
          !props.model.assistantPending() &&
          props.model.needsYouItems().length === 0
        }
      >
        <div class="agent-message assistant orchestrator-welcome-bubble" role="note">
          <p>
            Hey — tell me what you’d like to build or tweak, and I’ll draft the Tickets, kick off
            builds, and ping you here whenever something needs your eye.
          </p>
        </div>
      </Show>
      <For each={chapteredItems()} keyed={(entry) => entry.item.id}>
        {(entryItem) => {
          const item = () => entryItem().item;
          const chapterDivider = () => entryItem().divider;
          const conversationEntry = () => {
            const current = item();
            return current.kind === "conversation" ? current.entry : undefined;
          };
          const agentMessage = () => {
            const current = item();
            return current.kind === "change-agent" ? current.message : undefined;
          };
          const activityMessages = () => {
            const current = item();
            return current.kind === "activity-group" ? current.messages : undefined;
          };
          const isMilestoneEntry = () => {
            const entry = conversationEntry();
            return entry ? Boolean(autoTransitionMilestoneLabel(entry)) : false;
          };
          return (
            <>
              <Show when={chapterDivider() && !isMilestoneEntry()}>
                {(label) => (
                  <div class="chat-chapter-divider">
                    <span>{label()}</span>
                  </div>
                )}
              </Show>
              <Show
                when={conversationEntry()}
                fallback={
                  <Show
                    when={activityMessages()}
                    fallback={
                      <Show when={agentMessage()}>
                        {(message) => (
                          <ChangeAgentMessage
                            message={message()}
                            stopped={buildAgentActivityStopped(props.model.agent())}
                            onNavigate={
                              props.model.canDevelopProject()
                                ? (message, kind) =>
                                    void props.model.openChatActivity(message, kind)
                                : undefined
                            }
                          />
                        )}
                      </Show>
                    }
                  >
                    {(messages) => (
                      <ChangeAgentActivityGroup
                        messages={messages()}
                        stopped={buildAgentActivityStopped(props.model.agent())}
                        onNavigate={
                          props.model.canDevelopProject()
                            ? (message, kind) => void props.model.openChatActivity(message, kind)
                            : undefined
                        }
                      />
                    )}
                  </Show>
                }
              >
                {(entry) => {
                  const milestone = () => autoTransitionMilestoneLabel(entry());
                  const referencedTickets = () =>
                    extractReferencedTickets(
                      entry(),
                      props.model.ticketList(),
                      props.model.assistantTicketID(),
                    );
                  const broadcastPayload = () => {
                    const raw = entry().payload?.["workerBroadcast"] as
                      | { ticketId?: unknown; gate?: unknown; summary?: unknown }
                      | undefined;
                    if (!raw || typeof raw.ticketId !== "string" || typeof raw.gate !== "string") {
                      return undefined;
                    }
                    return {
                      ticketId: raw.ticketId,
                      gate: raw.gate as
                        | "needs-reply"
                        | "ready-for-review"
                        | "blocked"
                        | "delivered",
                      summary: typeof raw.summary === "string" ? raw.summary : entry().body,
                    };
                  };
                  const broadcastStatus = () => {
                    const payload = broadcastPayload();
                    if (!payload) return undefined;
                    const ticket = props.model
                      .ticketList()
                      .find((candidate) => candidate.id === payload.ticketId);
                    const pendingInbox = props.model
                      .needsYouItems()
                      .find((item) => item.ticketId === payload.ticketId);
                    if (payload.gate === "delivered" || ticket?.state === "done") {
                      return {
                        tone: "is-done",
                        dot: "is-ready",
                        tag: "Delivered",
                        cta: "Open ↗",
                        resolved: true,
                        onClick: () => props.model.selectTicket(payload.ticketId),
                      };
                    }
                    if (payload.gate === "ready-for-review") {
                      const active =
                        pendingInbox?.target === "review" || ticket?.state === "in-progress";
                      return {
                        tone: active ? "is-ready" : "is-done",
                        dot: "is-ready",
                        tag: active ? "Ready for review" : "Reviewed",
                        cta: active ? "Review →" : "Open ↗",
                        resolved: !active,
                        onClick: () => {
                          if (pendingInbox && pendingInbox.target === "review") {
                            void props.model.openInboxItem(pendingInbox, false);
                            return;
                          }
                          props.model.selectTicket(payload.ticketId);
                        },
                      };
                    }
                    if (payload.gate === "blocked") {
                      const active = Boolean(pendingInbox);
                      return {
                        tone: active ? "is-attention" : "is-done",
                        dot: active ? "is-amber" : "is-ready",
                        tag: active ? "Needs attention" : "Resolved",
                        cta: active ? "Check build →" : "Open thread",
                        resolved: !active,
                        onClick: () => props.model.openTicketThread(payload.ticketId),
                      };
                    }
                    // needs-reply
                    const stillWaiting = Boolean(pendingInbox && pendingInbox.target !== "review");
                    return {
                      tone: stillWaiting ? "is-attention" : "is-done",
                      dot: stillWaiting ? "is-amber" : "is-ready",
                      tag: stillWaiting ? "Needs your reply" : "Answered",
                      cta: stillWaiting ? "Reply →" : "Thread",
                      resolved: !stillWaiting,
                      onClick: () => props.model.openTicketThread(payload.ticketId),
                    };
                  };
                  const broadcastData = () => {
                    const payload = broadcastPayload();
                    const status = broadcastStatus();
                    return payload && status ? { payload, status } : undefined;
                  };
                  return (
                    <Show
                      when={!milestone()}
                      fallback={
                        <div class="chat-milestone-pill" role="note">
                          <span>{milestone()}</span>
                        </div>
                      }
                    >
                      <Show
                        when={broadcastData()}
                        fallback={
                          <>
                            <ConversationEntryCard
                              entry={entry()}
                              grouped={entryItem().grouped}
                              answered={
                                props.model.answeredQuestionIDs().has(entry().id) ||
                                Boolean(props.model.answerSummary(entry().id))
                              }
                              answerSummary={props.model.answerSummary(entry().id)}
                              requirementCurrent={
                                props.model.latestRevision()?.id === entry().requirementRevisionId
                              }
                              previousRequirement={previousRequirementByEntryID().get(entry().id)}
                              requirementApproved={Boolean(
                                props.model
                                  .detail()
                                  ?.revisions.find(
                                    (revision) => revision.id === entry().requirementRevisionId,
                                  )?.approvalId,
                              )}
                              requirementVisible={
                                props.model.workspaceView() === "ticket" &&
                                Boolean(props.model.assistantTicketID())
                              }
                              pending={props.model.assistantPending()}
                              initialAnswer={props.model.restoredInterviewAnswer(entry().id)}
                              answerStorageKey={`interview-answer:${props.model.bootstrap.session.user.id}:${entry().id}`}
                              canAnswer={
                                props.model.pendingInterview() &&
                                props.model.currentInterviewQuestion()?.id === entry().id
                              }
                              onPause={() => props.model.pauseClarification(true)}
                              onResume={() => {
                                props.model.pauseClarification(false);
                                props.model.setAgentOpen(true);
                              }}
                              onAnswer={(event, question) =>
                                void props.model.answerInterview(event, entry().id, question)
                              }
                              onQuickAnswer={(question, answer) =>
                                void props.model.submitInterviewAnswer(entry().id, question, answer)
                              }
                              onRequestCustomReply={
                                props.onRequestCustomReply
                                  ? (question, selectedOptionIds) => {
                                      const ticketID = props.model.assistantTicketID();
                                      props.onRequestCustomReply?.({
                                        entryID: entry().id,
                                        question,
                                        selectedOptionIds,
                                        label: ticketID
                                          ? `Replying to ${ticketReference(ticketID)} question`
                                          : "Replying to question",
                                      });
                                    }
                                  : undefined
                              }
                              onReviewRequirements={() => reviewRequirements(props.model, entry())}
                              onCitation={(citation) => openCitation(props.model, citation)}
                            />
                            <Show when={referencedTickets().length > 0}>
                              <OrchestratorTicketCardRow
                                tickets={referencedTickets()}
                                reviewTicketID={reviewTicketID()}
                                selectedTicketID={props.model.selectedTicketID()}
                                onOpen={(ticketID) => props.model.selectTicket(ticketID)}
                                onOpenThread={(ticketID) => props.model.openTicketThread(ticketID)}
                              />
                            </Show>
                          </>
                        }
                      >
                        {(data) => (
                          <button
                            type="button"
                            id={`conversation-entry-${entry().id}`}
                            class={`agent-message assistant orchestrator-broadcast-bubble ${data().status.tone}${data().status.resolved ? " is-resolved" : ""}`}
                            onClick={data().status.onClick}
                          >
                            <span class="orchestrator-broadcast-eyebrow">
                              <span
                                class={`chat-thread-dot ${data().status.dot}`}
                                aria-hidden="true"
                              />
                              <span class="orchestrator-broadcast-ref">
                                {ticketReference(data().payload.ticketId)}
                              </span>
                              <span class="orchestrator-broadcast-state">{data().status.tag}</span>
                            </span>
                            <span class="orchestrator-broadcast-body">
                              {entry().body.trim() || data().payload.summary}
                            </span>
                            <span class="orchestrator-broadcast-cta">{data().status.cta}</span>
                          </button>
                        )}
                      </Show>
                    </Show>
                  );
                }}
              </Show>
            </>
          );
        }}
      </For>
      <OrchestratorActionCards model={props.model} />
      <Show when={props.model.streamedAnswer()}>
        <article
          class="agent-message assistant"
          aria-label="Assistant streaming response"
          aria-busy="true"
        >
          <div
            class="markdown-body"
            innerHTML={markdownHTML(props.model.streamedAnswer()?.text ?? "")}
          />
        </article>
      </Show>
      <Show
        when={
          (props.model.assistantPending() && !props.model.streamedAnswer()) ||
          Boolean(
            props.model.assistantTicketID() &&
              props.model.threadChange() &&
              (props.model.threadChange()?.buildTurnState === "running" ||
                props.model.threadChange()?.buildTurnState === "queued" ||
                props.model.threadChange()?.state === "working" ||
                props.model.threadChange()?.state === "verifying" ||
                props.model.threadChange()?.state === "delivering"),
          )
        }
      >
        <article
          class="agent-message assistant is-working-bubble"
          role="status"
          aria-label="Assistant working"
          aria-busy="true"
        >
          <span class="chat-working-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span class="chat-working-label">
            {props.model.assistantPending()
              ? replyProgressLabel(props.model)
              : props.model.threadChange()?.state === "verifying"
                ? "Verifying branch…"
                : props.model.threadChange()?.state === "delivering"
                  ? "Delivering changes…"
                  : "Coding Agent working…"}
          </span>
        </article>
      </Show>
      <Show
        when={
          props.model.visibleConversation().length === 0 &&
          !props.model.assistantPending() &&
          !["uncertain", "failed", "stopped"].includes(
            props.model.conversation()?.turn?.state ?? "",
          )
        }
      >
        <Show
          when={
            !props.model.assistantContextLoading() &&
            props.model.conversationMode() === "plan" &&
            !props.model.assistantTicketID()
          }
          fallback={
            <div class="agent-empty compact">
              <Icon name="agent" />
              <p>
                {props.model.assistantContextLoading()
                  ? "Loading conversation…"
                  : props.model.conversationMode() === "build"
                    ? props.model.preparingImplementation()
                      ? "Choose reasoning for this Ticket's first Build."
                      : !props.model.agentViewLoaded()
                        ? "Loading implementation…"
                        : props.model.threadChange()
                          ? buildAgentEmptyMessage(props.model.agent())
                          : "Approve the latest Requirement Revision to start Build."
                    : props.model.assistantTicketID()
                      ? "Ask about this Ticket, or tell me what needs clarifying."
                      : "Ask about the Project, or describe a change you want to work on."}
              </p>
            </div>
          }
        >
          <OrchestratorPulseWelcome model={props.model} />
        </Show>
      </Show>
    </div>
  );
}
