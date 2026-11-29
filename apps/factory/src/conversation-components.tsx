import { createMemo, createSignal, For, Show } from "solid-js";
import { z } from "zod";
import {
  type InterviewAnswer,
  type InterviewQuestion,
  interviewAnswerInput,
  interviewQuestionInput,
} from "#conversation-domain/conversation";
import { requirementContentInput } from "#requirement-domain/content";
import type { AgentMessage } from "./agent/contracts";
import { composerKeyDown, resizeComposer } from "./assistant-interaction";
import { attachmentText, readAttachmentContent } from "./attachments/composer";
import { TextareaAttachments } from "./attachments/ui";
import {
  activeActivity,
  activityGroupState,
  activityGroupSummary,
  activityStatus,
} from "./conversation-activity";
import { diffSpecProposals, type SpecProposalSnapshot } from "./conversation-proposal-diff";
import { markdownHTML } from "./editor/client";
import { Icon } from "./icon";
import { interviewOptions, splitInlineCode } from "./interview-options";
import type { ConversationEntry } from "./project-agent/contracts";
import { CopyButton } from "./ui/feedback";

function InlineCodeText(props: { text: string }) {
  const parts = createMemo(() => splitInlineCode(props.text));
  return <For each={parts()}>{(part) => (part.code ? <code>{part.text}</code> : part.text)}</For>;
}

function MessageCopy(props: { text: string; scope: string; user?: boolean }) {
  return (
    <div class="agent-message-actions">
      <CopyButton
        class="quiet-button"
        value={props.text}
        scope={props.scope}
        accessibleLabel={props.user ? "Copy user message" : "Copy Assistant message"}
      />
    </div>
  );
}
const proposalTicketSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().optional(),
});

const proposalEpicSchema = z.object({
  epic: z.object({
    title: z.string().trim().min(1),
    description: z.string().default(""),
  }),
  members: z
    .array(
      z.object({
        title: z.string().trim().min(1),
      }),
    )
    .default([]),
});

interface ProposalCardPreview {
  readonly kind: "spec" | "epic";
  readonly badge: string;
  readonly title: string;
  readonly summary: string;
  readonly checklistLabel: string;
  readonly checklistItems: readonly string[];
  readonly memberCount?: number | undefined;
  readonly showBodyNote: boolean;
}

function parseProposalCardPreview(entry: ConversationEntry): ProposalCardPreview | undefined {
  const epicParsed = proposalEpicSchema.safeParse(entry.payload["epicProposal"]);
  if (epicParsed.success) {
    const { epic, members } = epicParsed.data;
    const summary = epic.description.trim();
    const body = entry.body.trim();
    return {
      kind: "epic",
      badge: "Epic Proposal",
      title: epic.title,
      summary: summary || body,
      checklistLabel: "Proposed Tickets",
      checklistItems: members.map((member) => member.title),
      memberCount: members.length,
      showBodyNote: Boolean(body && summary && body !== summary),
    };
  }
  const requirementParsed = requirementContentInput.safeParse(entry.payload["requirement"]);
  if (requirementParsed.success) {
    const ticketParsed = proposalTicketSchema.safeParse(entry.payload["ticket"]);
    const summary = requirementParsed.data.summary.trim();
    const body = entry.body.trim();
    return {
      kind: "spec",
      badge: "Spec Proposal",
      title: ticketParsed.success ? ticketParsed.data.title : "Proposed Specification",
      summary,
      checklistLabel: "Acceptance criteria",
      checklistItems: requirementParsed.data.acceptanceCriteria,
      showBodyNote: Boolean(body && body !== summary),
    };
  }
  return undefined;
}

export function conversationQuestion(entry: ConversationEntry): InterviewQuestion | undefined {
  const parsed = interviewQuestionInput.safeParse(entry.payload["question"]);
  return parsed.success ? parsed.data : undefined;
}

function InterviewAnswerForm(props: {
  question: InterviewQuestion;
  pending: boolean;
  initialAnswer: InterviewAnswer | undefined;
  storageKey: string;
  onSubmit(event: SubmitEvent): void;
  onQuickAnswer?:
    | ((answer: { selectedOptionIds: string[]; customText: string }) => void)
    | undefined;
  onRequestCustomReply?: ((selectedOptionIds: string[]) => void) | undefined;
  onPause(): void;
}) {
  const question = props.question;
  let restored = props.initialAnswer;
  try {
    restored = interviewAnswerInput.parse(
      JSON.parse(localStorage.getItem(props.storageKey) ?? "null"),
    );
  } catch {
    /* Use admitted pending answer or an empty form. */
  }
  const choiceQuestion = question.type === "free-text" ? undefined : question;
  const choices = interviewOptions(question);
  const restoredCustom = restored?.selectedOptionIds.some((id) =>
    choices.customOptionIds.includes(id),
  );
  const [selected, setSelected] = createSignal<string[]>(
    restored?.selectedOptionIds.filter((id) => !choices.customOptionIds.includes(id)) ?? [],
  );
  const [customEnabled, setCustomEnabled] = createSignal(
    !props.onRequestCustomReply &&
      (question.type === "free-text" || !!restored?.customText || !!restoredCustom),
  );
  const [customText, setCustomText] = createSignal(restored?.customText ?? "");
  function retain(answer: InterviewAnswer) {
    try {
      localStorage.setItem(props.storageKey, JSON.stringify(answer));
    } catch {
      /* The visible form still retains input. */
    }
  }
  const valid = () => selected().length > 0 || (customEnabled() && !!customText().trim());
  function choose(id: string, checked: boolean) {
    const ids =
      question.type === "single-select"
        ? [id]
        : checked
          ? [...selected(), id]
          : selected().filter((value) => value !== id);
    setSelected(ids);
    if (question.type === "single-select") {
      setCustomEnabled(false);
    }
    retain({
      selectedOptionIds: ids,
      customText: question.type !== "single-select" && customEnabled() ? customText() : "",
    });
  }

  // Unified-composer mode: 1-click option chips for single-select, zero duplicate textarea inside the card!
  if (props.onRequestCustomReply) {
    if (question.type === "free-text") {
      return (
        <div class="interview-unified-actions">
          <button
            type="button"
            class="agent-control primary"
            disabled={props.pending}
            onClick={() => props.onRequestCustomReply?.([])}
          >
            Reply below
          </button>
          <button type="button" class="quiet-button" onClick={props.onPause}>
            Pause
          </button>
        </div>
      );
    }
    if (question.type === "single-select" && props.onQuickAnswer) {
      return (
        <div class="interview-quick-choices">
          <fieldset class="interview-choice-chips" aria-label="Answer options">
            <For each={choices.options}>
              {(option) => (
                <button
                  type="button"
                  class="interview-choice-chip"
                  disabled={props.pending}
                  onClick={() =>
                    props.onQuickAnswer?.({ selectedOptionIds: [option.id], customText: "" })
                  }
                >
                  <strong>
                    <InlineCodeText text={option.label} />
                  </strong>
                  <Show when={option.description}>
                    {(description) => (
                      <small>
                        <InlineCodeText text={description()} />
                      </small>
                    )}
                  </Show>
                </button>
              )}
            </For>
          </fieldset>
          <div class="interview-answer-actions">
            <Show when={choiceQuestion?.allowCustom}>
              <button
                type="button"
                class="quiet-button"
                disabled={props.pending}
                onClick={() => props.onRequestCustomReply?.([])}
              >
                Write custom answer…
              </button>
            </Show>
            <button type="button" class="quiet-button" onClick={props.onPause}>
              Pause
            </button>
          </div>
        </div>
      );
    }
    // Multi-select with unified bottom composer for custom note
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selected().length > 0 && props.onQuickAnswer) {
            props.onQuickAnswer({ selectedOptionIds: selected(), customText: "" });
          } else {
            props.onSubmit(event);
          }
        }}
      >
        <fieldset class="interview-options" aria-label="Answer options">
          <For each={choices.options}>
            {(option) => (
              <label>
                <input
                  type="checkbox"
                  name="option"
                  value={option.id}
                  checked={selected().includes(option.id)}
                  onChange={(event) => choose(option.id, event.currentTarget.checked)}
                />
                <span>
                  <strong>
                    <InlineCodeText text={option.label} />
                  </strong>
                  <Show when={option.description}>
                    {(description) => (
                      <small>
                        <InlineCodeText text={description()} />
                      </small>
                    )}
                  </Show>
                </span>
              </label>
            )}
          </For>
        </fieldset>
        <div class="interview-answer-actions">
          <Show when={choiceQuestion?.allowCustom}>
            <button
              type="button"
              class="quiet-button"
              disabled={props.pending}
              onClick={() => props.onRequestCustomReply?.(selected())}
            >
              Add custom answer…
            </button>
          </Show>
          <button type="button" class="quiet-button" onClick={props.onPause}>
            Pause
          </button>
          <button
            type="submit"
            class="agent-control primary"
            disabled={props.pending || selected().length === 0}
          >
            Continue
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={props.onSubmit}>
      <Show when={choiceQuestion}>
        <fieldset class="interview-options" aria-label="Answer options">
          <For each={choices.options}>
            {(option) => (
              <label>
                <input
                  type={question.type === "multi-select" ? "checkbox" : "radio"}
                  name="option"
                  value={option.id}
                  checked={selected().includes(option.id)}
                  onChange={(event) => choose(option.id, event.currentTarget.checked)}
                />
                <span>
                  <strong>
                    <InlineCodeText text={option.label} />
                  </strong>
                  <Show when={option.description}>
                    {(description) => (
                      <small>
                        <InlineCodeText text={description()} />
                      </small>
                    )}
                  </Show>
                </span>
              </label>
            )}
          </For>
          <Show when={choiceQuestion?.allowCustom}>
            <label>
              <input
                type={question.type === "multi-select" ? "checkbox" : "radio"}
                name={question.type === "single-select" ? "option" : "custom-choice"}
                value=""
                checked={customEnabled()}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked;
                  setCustomEnabled(enabled);
                  if (question.type === "single-select") setSelected([]);
                  retain({
                    selectedOptionIds: question.type === "single-select" ? [] : selected(),
                    customText: enabled ? customText() : "",
                  });
                }}
              />
              <span>
                <strong>
                  {question.type === "single-select" ? "Something else" : "Add another answer"}
                </strong>
                <Show when={choices.customDescription}>
                  <small>{choices.customDescription}</small>
                </Show>
              </span>
            </label>
          </Show>
        </fieldset>
      </Show>
      <Show when={customEnabled()}>
        <TextareaAttachments
          disabled={props.pending}
          scopeKey={props.storageKey}
          content={customText()}
        >
          <textarea
            rows={1}
            onKeyDown={composerKeyDown}
            name="custom"
            aria-label="Custom answer"
            placeholder={question.type === "free-text" ? question.placeholder : "Write your answer"}
            value={attachmentText(customText())}
            onInput={(event) => {
              const text = readAttachmentContent(event.currentTarget);
              setCustomText(text);
              resizeComposer(event.currentTarget);
              retain({ selectedOptionIds: selected(), customText: text });
            }}
          />
        </TextareaAttachments>
      </Show>
      <div class="interview-answer-actions">
        <button type="button" class="quiet-button" onClick={props.onPause}>
          Pause clarification
        </button>
        <button type="submit" class="agent-control primary" disabled={props.pending || !valid()}>
          Continue
        </button>
      </div>
    </form>
  );
}

export function ChangeAgentMessage(props: {
  message: AgentMessage;
  stopped?: boolean;
  onActivityToggle?: (open: boolean) => void;
  onNavigate?: ((message: AgentMessage, kind: "file" | "diff") => void) | undefined;
}) {
  return (
    <Show
      when={props.message.activity}
      fallback={
        <article
          class={`agent-message ${props.message.role}`}
          id={`coding-message-${props.message.id}`}
          tabindex="-1"
        >
          <small class="sr-only">{props.message.role === "user" ? "You" : "Assistant"}</small>
          <div class="markdown-body" innerHTML={markdownHTML(props.message.text)} />
          <Show when={props.message.truncated}>
            <p class="activity-truncation">
              Shortened message preview. Copy includes only the shown text.
            </p>
          </Show>
          <Show when={props.message.role !== "tool"}>
            <MessageCopy
              text={props.message.text}
              scope={props.message.id}
              user={props.message.role === "user"}
            />
          </Show>
        </article>
      }
    >
      {(activity) => (
        <details
          class={`agent-activity ${activityStatus(props.message, props.stopped)}`}
          onToggle={(event) => props.onActivityToggle?.(event.currentTarget.open)}
        >
          <summary class="agent-activity-heading">
            <Icon name="chevron" />
            <span class="activity-name sr-only">{activity().name}</span>
            <span class="activity-command" title={props.message.text}>
              {props.message.text}
            </span>
            <span class="activity-status">
              <span class="activity-indicator" aria-hidden="true" />
              {activityStatus(props.message, props.stopped) === "interrupted"
                ? "Interrupted"
                : activity().status === "completed"
                  ? "Done"
                  : activity().status === "error"
                    ? "Failed"
                    : activity().status === "pending"
                      ? "Queued"
                      : "Running"}
            </span>
          </summary>
          <div class="agent-activity-content">
            <Show when={activityStatus(props.message, props.stopped) === "interrupted"}>
              <p class="activity-truncation" role="note">
                Workspace stopped before a final tool result was recorded. Retained output is not a
                successful check.
              </p>
            </Show>
            <Show when={activity().navigation && props.onNavigate}>
              <div class="agent-activity-navigation">
                <button
                  type="button"
                  class="quiet-button"
                  onClick={() => props.onNavigate?.(props.message, "file")}
                >
                  Open file in IDE
                </button>
                <Show when={activity().navigation?.diff}>
                  <button
                    type="button"
                    class="quiet-button"
                    onClick={() => props.onNavigate?.(props.message, "diff")}
                  >
                    Open recorded diff
                  </button>
                </Show>
              </div>
            </Show>
            <pre class="activity-command-full" tabindex="0">
              {props.message.text}
            </pre>
            <Show when={activity().detail}>
              {(detail) => (
                <pre class="activity-output" tabindex="0">
                  {detail()}
                </pre>
              )}
            </Show>
            <Show when={activity().truncated}>
              <p class="activity-truncation" role="note">
                This is a shortened activity preview, not the complete command or output.
              </p>
            </Show>
          </div>
        </details>
      )}
    </Show>
  );
}

export function ChangeAgentActivityGroup(props: {
  messages: AgentMessage[];
  stopped?: boolean;
  onNavigate?: ((message: AgentMessage, kind: "file" | "diff") => void) | undefined;
}) {
  const [expanded, setExpanded] = createSignal(false);
  const [opened, setOpened] = createSignal<ReadonlySet<string>>(new Set());
  const contentID = () =>
    `activity-group-${props.messages[0]?.id.replaceAll(/[^a-zA-Z0-9_-]/g, "-")}`;
  return (
    <fieldset class="agent-activity-group" aria-label="Grouped tool activity">
      <Show when={props.messages.length > 1}>
        <button
          type="button"
          class="activity-group-toggle"
          aria-expanded={expanded() ? "true" : "false"}
          aria-controls={contentID()}
          onClick={() => setExpanded((value) => !value)}
        >
          <Icon name="chevron" />
          <span class="activity-group-summary" title={activityGroupSummary(props.messages)}>
            {activityGroupSummary(props.messages)}
          </span>
          <span class="activity-group-state">
            {activityGroupState(props.messages, props.stopped)}
          </span>
        </button>
      </Show>
      <div id={contentID()} class="activity-group-calls">
        <For each={props.messages} keyed={(message) => message.id}>
          {(message) => (
            <div
              hidden={
                props.messages.length > 1 &&
                !expanded() &&
                !activeActivity(message(), props.stopped) &&
                activityStatus(message(), props.stopped) !== "interrupted" &&
                message().activity?.status !== "error" &&
                !opened().has(message().id)
              }
            >
              <ChangeAgentMessage
                message={message()}
                stopped={props.stopped ?? false}
                onNavigate={props.onNavigate}
                onActivityToggle={(open) =>
                  setOpened((previous) => {
                    const next = new Set(previous);
                    if (open) next.add(message().id);
                    else next.delete(message().id);
                    return next;
                  })
                }
              />
            </div>
          )}
        </For>
      </div>
    </fieldset>
  );
}

function formatChatClock(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function chatInitials(name: string | undefined): string {
  const parts = (name ?? "You").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return (parts[0] ?? "U").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts.at(-1)?.[0] ?? ""}`.toUpperCase();
}

export function ConversationEntryCard(props: {
  entry: ConversationEntry;
  grouped?: boolean | undefined;
  userName?: string | undefined;
  userAvatarUrl?: string | undefined;
  answered: boolean;
  answerSummary: string | undefined;
  requirementApproved: boolean;
  requirementCurrent: boolean;
  previousRequirement?: SpecProposalSnapshot | undefined;
  canAnswer: boolean;
  pending: boolean;
  initialAnswer: InterviewAnswer | undefined;
  answerStorageKey: string;
  onAnswer(event: SubmitEvent, question: InterviewQuestion): void;
  onQuickAnswer?:
    | ((
        question: InterviewQuestion,
        answer: { selectedOptionIds: string[]; customText: string },
      ) => void)
    | undefined;
  onRequestCustomReply?:
    | ((question: InterviewQuestion, selectedOptionIds: string[]) => void)
    | undefined;
  onPause(): void;
  onResume(): void;
  requirementVisible: boolean;
  onReviewRequirements(): void;
  onCitation(citation: ConversationEntry["citations"][number]): void;
}) {
  const entry = props.entry;
  const question = conversationQuestion(entry);
  if (entry.kind === "question" && question) {
    return (
      <Show
        when={!props.answered}
        fallback={
          <details class="answered-question">
            <summary>
              {(props.answerSummary ?? "Answered").slice(0, 88)}
              {(props.answerSummary?.length ?? 0) > 88 ? "…" : ""}
            </summary>
            <p>
              <InlineCodeText text={entry.body} />
            </p>
            <MessageCopy text={entry.body} scope={entry.id} />
            <div class="markdown-body" innerHTML={markdownHTML(props.answerSummary ?? "")} />
            <MessageCopy text={props.answerSummary ?? ""} scope={`${entry.id}:answer`} user />
          </details>
        }
      >
        <article class="conversation-question" id={`conversation-entry-${entry.id}`} tabindex="-1">
          <Show when={String(entry.payload["message"] ?? "")}>
            {(message) => (
              <p>
                <InlineCodeText text={message()} />
              </p>
            )}
          </Show>
          <strong>
            <InlineCodeText text={entry.body} />
          </strong>
          <MessageCopy
            text={[String(entry.payload["message"] ?? ""), entry.body].filter(Boolean).join("\n\n")}
            scope={entry.id}
          />
          <Show when={!props.answered}>
            <Show
              when={props.canAnswer}
              fallback={
                <button type="button" class="quiet-button" onClick={props.onResume}>
                  Continue clarification
                </button>
              }
            >
              <InterviewAnswerForm
                question={question}
                pending={props.pending}
                initialAnswer={props.initialAnswer}
                storageKey={props.answerStorageKey}
                onSubmit={(event) => props.onAnswer(event, question)}
                onQuickAnswer={
                  props.onQuickAnswer
                    ? (answer) => props.onQuickAnswer?.(question, answer)
                    : undefined
                }
                onRequestCustomReply={
                  props.onRequestCustomReply
                    ? (selectedOptionIds) =>
                        props.onRequestCustomReply?.(question, selectedOptionIds)
                    : undefined
                }
                onPause={props.onPause}
              />
            </Show>
          </Show>
        </article>
      </Show>
    );
  }
  if (entry.kind === "requirement") {
    const preview = parseProposalCardPreview(entry);
    const isEpic = Boolean(entry.payload["epicProposal"]);
    const actionLabel = isEpic
      ? "Review Epic"
      : entry.payload["ticketId"]
        ? "Open Spec"
        : "Review & Create Ticket";
    const visibleCriteria = preview ? preview.checklistItems.slice(0, 2) : [];
    const remainingCriteria = preview
      ? Math.max(0, preview.checklistItems.length - visibleCriteria.length)
      : 0;
    const [showDiff, setShowDiff] = createSignal(true);
    const proposalDiff = createMemo(() => {
      if (!preview || isEpic) return undefined;
      return diffSpecProposals(props.previousRequirement, {
        title: preview.title,
        summary: preview.summary,
        acceptanceCriteria: preview.checklistItems,
      });
    });

    return (
      <article
        class={`agent-message assistant conversation-requirement spec-proposal-card${isEpic ? " is-epic" : ""}${props.grouped ? " is-grouped" : ""}`}
        id={`conversation-entry-${entry.id}`}
        tabindex="-1"
      >
        <div class="msg-avatar-col" aria-hidden="true">
          <Show when={!props.grouped}>
            <span class="agent-message-avatar">
              <Icon name="agent" />
            </span>
          </Show>
        </div>
        <div class="msg-main-col">
          <Show when={!props.grouped}>
            <div class="msg-meta-row">
              <strong class="agent-message-sender">Orchestrator</strong>
              <Show when={formatChatClock(entry.createdAt)}>
                {(clock) => <time class="msg-time">{clock()}</time>}
              </Show>
            </div>
          </Show>
          <MessageCopy text={entry.body} scope={entry.id} />

          <Show when={preview?.showBodyNote}>
            <div
              class="spec-proposal-commentary markdown-body"
              innerHTML={markdownHTML(entry.body)}
            />
          </Show>

          <div class="spec-proposal-sheet">
            <header class="spec-proposal-top">
              <span class="spec-proposal-badge" data-kind={isEpic ? "epic" : "spec"}>
                <Icon name={isEpic ? "epic" : "ticket"} />
                <span>{preview?.badge ?? (isEpic ? "Epic Proposal" : "Spec Proposal")}</span>
              </span>
              <Show when={proposalDiff()?.hasDiff}>
                {(hasDiff) => (
                  <Show when={hasDiff()}>
                    <button
                      type="button"
                      class="spec-proposal-diff-toggle"
                      aria-pressed={showDiff() ? "true" : "false"}
                      onClick={() => setShowDiff((open) => !open)}
                    >
                      {showDiff() ? "Diff" : "View diff"}
                      <Show when={(proposalDiff()?.addedCount ?? 0) > 0}>
                        <span class="is-added">+{proposalDiff()?.addedCount}</span>
                      </Show>
                      <Show when={(proposalDiff()?.removedCount ?? 0) > 0}>
                        <span class="is-removed">-{proposalDiff()?.removedCount}</span>
                      </Show>
                    </button>
                  </Show>
                )}
              </Show>
              <Show when={preview?.memberCount}>
                {(count) => (
                  <span class="spec-proposal-count">
                    {count()} {count() === 1 ? "Ticket" : "Tickets"}
                  </span>
                )}
              </Show>
              <Show when={preview?.title}>
                {(title) => <h3 class="spec-proposal-title">{title()}</h3>}
              </Show>
            </header>

            <Show
              when={preview}
              fallback={<div class="markdown-body" innerHTML={markdownHTML(entry.body)} />}
            >
              {(card) => (
                <Show
                  when={proposalDiff()?.hasDiff && showDiff()}
                  fallback={
                    <>
                      <Show when={card().summary}>
                        {(summary) => <p class="spec-proposal-summary">{summary()}</p>}
                      </Show>

                      <Show when={visibleCriteria.length > 0}>
                        <ul class="spec-proposal-checklist">
                          <For each={visibleCriteria}>
                            {(criterion) => (
                              <li class="spec-proposal-checklist-item">
                                <span class="spec-proposal-checkbox" aria-hidden="true" />
                                <span class="spec-proposal-criterion-text">
                                  <InlineCodeText text={criterion} />
                                </span>
                              </li>
                            )}
                          </For>
                          <Show when={remainingCriteria > 0}>
                            <li class="spec-proposal-more">+{remainingCriteria} more criteria</li>
                          </Show>
                        </ul>
                      </Show>
                    </>
                  }
                >
                  <section class="spec-proposal-diff" aria-label="Specification changes">
                    <Show when={proposalDiff()?.titleChange}>
                      {(change) => (
                        <div class="spec-diff-block">
                          <p class="spec-diff-line is-removed">− {change().before}</p>
                          <p class="spec-diff-line is-added">+ {change().after}</p>
                        </div>
                      )}
                    </Show>
                    <Show when={proposalDiff()?.summaryChange}>
                      {(change) => (
                        <div class="spec-diff-block">
                          <p class="spec-diff-line is-removed">− {change().before}</p>
                          <p class="spec-diff-line is-added">+ {change().after}</p>
                        </div>
                      )}
                    </Show>
                    <Show when={(proposalDiff()?.criteria.length ?? 0) > 0}>
                      <ul class="spec-diff-criteria">
                        <For each={proposalDiff()?.criteria ?? []}>
                          {(line) => (
                            <li class={`spec-diff-line is-${line.kind}`}>
                              <span class="spec-diff-sign" aria-hidden="true">
                                {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : "·"}
                              </span>
                              <span>
                                <InlineCodeText text={line.text} />
                              </span>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                  </section>
                </Show>
              )}
            </Show>

            <footer class="spec-proposal-footer">
              <div class="spec-proposal-meta">
                <Show when={props.requirementApproved}>
                  <span class="approved">Approved</span>
                </Show>
                <Show when={entry.requirementRevisionId && !props.requirementCurrent}>
                  <small class="spec-proposal-superseded">Superseded by a newer revision</small>
                </Show>
              </div>
              <Show when={isEpic || !props.requirementVisible}>
                <button
                  type="button"
                  class="spec-proposal-cta"
                  disabled={props.pending}
                  onClick={props.onReviewRequirements}
                >
                  <span>{actionLabel}</span>
                  <span aria-hidden="true">→</span>
                </button>
              </Show>
            </footer>
          </div>
        </div>
      </article>
    );
  }
  if (entry.kind === "mode-change") {
    return (
      <article class="conversation-boundary">
        <span>{entry.mode}</span>
        <p>{entry.body}</p>
      </article>
    );
  }
  const rendered = createMemo(() =>
    markdownHTML(
      entry.body,
      false,
      entry.citations.map((citation, index) => ({
        reference: citation.reference ?? index + 1,
        label: citation.label,
      })),
    ),
  );
  const isUser = entry.actor === "user";
  const senderLabel = isUser
    ? props.userName || "You"
    : entry.actor === "system"
      ? "System"
      : "Orchestrator";
  const clock = formatChatClock(entry.createdAt);
  return (
    <article
      class={`agent-message ${isUser ? "user" : "assistant"}${props.grouped ? " is-grouped" : ""}`}
      id={`conversation-entry-${entry.id}`}
      tabindex="-1"
    >
      <div class="msg-avatar-col" aria-hidden="true">
        <Show when={!props.grouped}>
          <Show
            when={isUser}
            fallback={
              <span class="agent-message-avatar">
                <Icon name="agent" />
              </span>
            }
          >
            <Show
              when={props.userAvatarUrl}
              fallback={
                <span class="agent-message-avatar is-user">{chatInitials(props.userName)}</span>
              }
            >
              {(src) => <img class="agent-message-avatar-img" src={src()} alt="" />}
            </Show>
          </Show>
        </Show>
      </div>
      <div class="msg-main-col">
        <Show when={!props.grouped}>
          <div class="msg-meta-row">
            <strong class="agent-message-sender">{senderLabel}</strong>
            <Show when={clock}>
              <time class="msg-time">{clock}</time>
            </Show>
          </div>
        </Show>
        <small class="sr-only">
          {entry.kind === "answer" ? "Your answer" : isUser ? "You" : "Assistant"}
        </small>
        {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: The parsed native citation buttons provide keyboard activation; this container only delegates their click events. */}
        <div
          class="markdown-body"
          innerHTML={rendered()}
          onClick={(event) => {
            if (!(event.target instanceof Element)) return;
            const button = event.target.closest<HTMLButtonElement>("button[data-citation]");
            if (!button || !event.currentTarget.contains(button)) return;
            const reference = Number(button.dataset["citation"]);
            const citation = entry.citations.find(
              (value, index) => (value.reference ?? index + 1) === reference,
            );
            if (citation) props.onCitation(citation);
          }}
        />
        <Show when={entry.actor !== "system"}>
          <MessageCopy text={entry.body} scope={entry.id} user={isUser} />
        </Show>
        <Show when={entry.citations.length && !rendered().includes('class="inline-citation"')}>
          <details class="conversation-sources">
            <summary>Sources</summary>
            <For each={entry.citations}>
              {(citation) => (
                <button
                  type="button"
                  title={citation.label}
                  onClick={() => props.onCitation(citation)}
                >
                  {citation.label}
                </button>
              )}
            </For>
          </details>
        </Show>
      </div>
    </article>
  );
}
