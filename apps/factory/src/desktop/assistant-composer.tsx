import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { AgentBlockers } from "../agent/configuration";
import { buildAgentHint, buildAgentStatus } from "../agent-view-state";
import { composerKeyDown, resizeComposer } from "../assistant-interaction";
import { readAttachmentContent } from "../attachments/composer";
import { TextareaAttachments } from "../attachments/ui";
import { conversationQuestion } from "../conversation-components";
import { Icon } from "../icon";
import { ticketReference } from "../projects/ticket-content";
import { ChatSkillPicker } from "../skills/chat-picker";
import { CopyButton } from "../ui/feedback";
import { insertDictatedText, VoiceInputButton } from "../ui/voice-input";
import type { AssistantPanelModel, InterviewReplyTarget } from "./assistant-panel-model";
import { RunningTasksFooter } from "./orchestrator-chrome";
import { ChatObjectPicker, insertTicketIntoComposer } from "./orchestrator-objects";
import { DOCK_DRAG_MIME, readDockDragPayload } from "./top-dock";

const OUTBOX_STORAGE_KEY = "factory:chat-outbox:v1";

type QueuedMap = Record<string, ReadonlyArray<{ id: string; text: string }>>;

function readPersistedOutbox(): QueuedMap {
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: QueuedMap = {};
    for (const [key, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const valid = list.filter(
        (item): item is { id: string; text: string } =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as { id?: unknown }).id === "string" &&
          typeof (item as { text?: unknown }).text === "string",
      );
      if (valid.length > 0) out[key] = valid;
    }
    return out;
  } catch {
    return {};
  }
}

function persistOutbox(map: QueuedMap): void {
  try {
    const cleaned: QueuedMap = {};
    for (const [key, list] of Object.entries(map)) {
      if (list.length > 0) cleaned[key] = list;
    }
    if (Object.keys(cleaned).length === 0) localStorage.removeItem(OUTBOX_STORAGE_KEY);
    else localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(cleaned));
  } catch {
    /* Outbox remains active in memory. */
  }
}

function hasDockDragType(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  return Boolean(types && Array.from(types).includes(DOCK_DRAG_MIME));
}

function createComposerTicketDrop(model: AssistantPanelModel) {
  const [dropTarget, setDropTarget] = createSignal(false);

  const onDragEnter = (event: DragEvent) => {
    if (!hasDockDragType(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(true);
  };

  const onDragOver = (event: DragEvent) => {
    if (!hasDockDragType(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    setDropTarget(true);
  };

  const onDragLeave = (event: DragEvent) => {
    if (!dropTarget()) return;
    const container = event.currentTarget as HTMLElement;
    const related = event.relatedTarget as Node | null;
    if (!related || !container.contains(related)) {
      setDropTarget(false);
    }
  };

  const onDrop = (event: DragEvent) => {
    setDropTarget(false);
    if (!hasDockDragType(event)) return;
    const payload = readDockDragPayload(event);
    if (payload?.kind !== "ticket") return;
    const ticket = model.ticketList().find((candidate) => candidate.id === payload.ticketID);
    if (!ticket) return;
    event.preventDefault();
    event.stopPropagation();
    const form = event.currentTarget as HTMLFormElement;
    const textarea = form.querySelector<HTMLTextAreaElement>("textarea");
    if (!textarea) return;
    insertTicketIntoComposer(textarea, ticket);
  };

  return { dropTarget, onDragEnter, onDragOver, onDragLeave, onDrop };
}

function HistoricalCodingNotice(props: { model: AssistantPanelModel }) {
  return (
    <div class="agent-activity-notice" role="status">
      <p>
        Previous conversation. Viewing it does not change the shared active Coding context. Your
        drafts stay with their conversation.
      </p>
      <Show
        when={
          props.model.conversation()?.codingHistory &&
          !props.model.conversation()?.codingHistory?.messagesAvailable
        }
      >
        <p>
          Live history is unavailable. Saved prompts and snapshots are retained. Viewing history
          does not start compute.
        </p>
      </Show>
      <Show when={props.model.retainedCodingDraft()}>
        {(draft) => (
          <details class="conversation-retained-draft">
            <summary>Unsent draft</summary>
            <p>{draft()}</p>
            <CopyButton
              class="quiet-button"
              value={draft()}
              scope={props.model.assistantKey()}
              accessibleLabel="Copy retained draft"
            />
          </details>
        )}
      </Show>
      <button
        type="button"
        class="quiet-button"
        onClick={() =>
          props.model.setConversationSelections((previous) => ({
            ...previous,
            [props.model.conversationScope()]:
              props.model.conversation()?.activeCodingContextId ?? "original",
          }))
        }
      >
        Return to active Coding
      </button>
    </div>
  );
}

function BuildComposerSection(props: { model: AssistantPanelModel }) {
  const drop = createComposerTicketDrop(props.model);
  let buildTextarea: HTMLTextAreaElement | undefined;
  const reviewTicketID = () => {
    const next = props.model.nextInboxItem?.();
    return next && next.target === "review" && next.ticketId ? next.ticketId : undefined;
  };
  return (
    <>
      <Show
        when={
          props.model.agent().lastError &&
          !props.model.agent().codingPause &&
          !(
            props.model.agent().stopPending &&
            props.model.agent().lastError?.startsWith("Stop remains unconfirmed.")
          )
        }
      >
        <p class="inline-error" role="alert">
          {props.model.agent().lastError}
        </p>
      </Show>
      <Show when={props.model.agent().codingPause}>
        <p class="agent-activity-notice" role="status">
          Coding is paused, and your code is safe. Resume from the ticket once budget is available.
        </p>
      </Show>
      <Show when={props.model.agentViewLoaded() && !props.model.agentCanRun()}>
        <p class="agent-unavailable">
          {props.model.threadChange()?.state === "branch-pending"
            ? "Setting up the ticket branch. Coding will be ready in a moment."
            : `This ticket is ${props.model.threadChange()?.state ?? "unavailable"}. Coding chat is read-only.`}
        </p>
      </Show>
      <Show when={props.model.agentCanRun() && !props.model.agent().codingPause}>
        <form
          class="agent-composer build-composer"
          data-drop-target={drop.dropTarget() ? "true" : undefined}
          onDragEnter={drop.onDragEnter}
          onDragOver={drop.onDragOver}
          onDragLeave={drop.onDragLeave}
          onDrop={drop.onDrop}
          onSubmit={(event) => {
            if (!props.model.canPromptBuild()) {
              event.preventDefault();
              void props.model.startAgent();
            } else void props.model.promptAgent(event);
          }}
          onReset={(event) => {
            const input = event.currentTarget.querySelector("textarea");
            queueMicrotask(() => {
              if (input) resizeComposer(input);
            });
          }}
        >
          <Show when={drop.dropTarget() && props.model.canPromptBuild()}>
            <span class="composer-drop-hint" role="status">
              Drop Ticket to reference
            </span>
          </Show>
          <Show when={props.model.canPromptBuild()}>
            <TextareaAttachments
              disabled={props.model.pending() || props.model.assistantContextLoading()}
              scopeKey={props.model.agentCommandScope(
                "change-prompt",
                props.model.threadChange()?.id,
              )}
            >
              <textarea
                rows={1}
                onKeyDown={composerKeyDown}
                onInput={(event) => resizeComposer(event.currentTarget)}
                ref={(element) => {
                  buildTextarea = element;
                  props.model.restoreMessageDraft(element, () =>
                    props.model.agentCommandScope("change-prompt", props.model.threadChange()?.id),
                  );
                }}
                name="message"
                aria-label="Message conversation"
                placeholder={
                  props.model.codingWriterBlocked()
                    ? "Editing is held or being transferred. You can keep drafting…"
                    : props.model.agent().state === "failed"
                      ? "Describe what to fix…"
                      : props.model.agent().state === "stopped"
                        ? "Ask a question or describe the next change…"
                        : props.model.agentTurnBusy()
                          ? "Prepare your next instructions, or Stop to change direction…"
                          : "Ask a question or describe the next change…"
                }
                disabled={props.model.pending() || props.model.assistantContextLoading()}
              />
            </TextareaAttachments>
          </Show>
          <div class="agent-compose-toolbar">
            <Show when={props.model.canPromptBuild()}>
              <ChatSkillPicker
                projectID={props.model.selectedProjectID()}
                workType="build"
                changeID={props.model.threadChange()?.id}
                scope={props.model.agentCommandScope(
                  "change-prompt",
                  props.model.threadChange()?.id,
                )}
                disabled={props.model.pending() || props.model.assistantContextLoading()}
              />
              <ChatObjectPicker
                tickets={props.model.ticketList()}
                reviewTicketID={reviewTicketID()}
                disabled={props.model.pending() || props.model.assistantContextLoading()}
              />
            </Show>
            <div class="composer-actions">
              <Show when={props.model.canPromptBuild()}>
                <VoiceInputButton
                  compact
                  disabled={props.model.pending() || props.model.assistantContextLoading()}
                  onTranscript={(transcript) => {
                    if (buildTextarea) {
                      insertDictatedText(buildTextarea, transcript);
                      resizeComposer(buildTextarea);
                    }
                  }}
                />
              </Show>
              <Show
                when={props.model.agentNeedsResolution() || props.model.agentTurnBusy()}
                fallback={
                  <button
                    type="submit"
                    class="agent-control primary"
                    aria-label={
                      !props.model.canPromptBuild()
                        ? props.model.agent().state === "failed"
                          ? "Retry implementation"
                          : "Start implementation"
                        : "Send message"
                    }
                    disabled={
                      props.model.pending() ||
                      props.model.assistantContextLoading() ||
                      props.model.codingWriterBlocked() ||
                      !props.model.agentViewLoaded() ||
                      props.model.agentNeedsResolution() ||
                      Boolean(props.model.agent().commitOperation) ||
                      props.model.agent().stopPending ||
                      (!props.model.canPromptBuild() && !props.model.modelRelayConfigured()) ||
                      props.model.blockersFor(props.model.assistantTicketID() ?? "").length > 0
                    }
                    title={
                      !props.model.modelRelayConfigured()
                        ? "Connect a Factory model before starting implementation"
                        : buildAgentHint(props.model.agent())
                    }
                  >
                    <Icon name={props.model.canPromptBuild() ? "send" : "play"} />
                    <Show
                      when={!props.model.canPromptBuild()}
                      fallback={
                        <span class="sr-only">
                          {props.model.agent().state === "stopped" ? "Resume" : "Send"}
                        </span>
                      }
                    >
                      {props.model.agent().state === "failed" ? "Retry" : "Start"}
                    </Show>
                  </button>
                }
              >
                <button
                  type="button"
                  class="agent-control"
                  aria-label={
                    props.model.agentNeedsResolution() ? "Stop unresolved turn" : "Stop coding"
                  }
                  disabled={props.model.pending() || props.model.agent().stopPending}
                  onClick={() => void props.model.stopAgent()}
                >
                  <Icon name="stop" />
                  <span class="sr-only">
                    {props.model.agentNeedsResolution() ? "Stop unresolved turn" : "Stop"}
                  </span>
                </button>
              </Show>
            </div>
          </div>
        </form>
        <Show when={!props.model.modelRelayConfigured()}>
          <p class="agent-configuration-note">
            Model connection required before implementation can start.
          </p>
        </Show>
      </Show>
    </>
  );
}

function ConversationComposerForm(props: {
  model: AssistantPanelModel;
  replyTarget?: InterviewReplyTarget | undefined;
  onClearReplyTarget?: (() => void) | undefined;
}) {
  const drop = createComposerTicketDrop(props.model);
  let chatTextarea: HTMLTextAreaElement | undefined;
  const [queuedByThread, setQueuedByThread] = createSignal<QueuedMap>(readPersistedOutbox());
  const [browserOnline, setBrowserOnline] = createSignal(
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  );
  const [dispatchingQueue, setDispatchingQueue] = createSignal(false);

  if (typeof window !== "undefined") {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    onCleanup(() => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    });
  }

  createEffect(queuedByThread, (map) => {
    persistOutbox(map);
  });

  const threadKey = () => props.model.assistantKey();
  const queuedMessages = () => queuedByThread()[threadKey()] ?? [];

  function removeQueued(id: string) {
    const key = threadKey();
    setQueuedByThread((previous) => ({
      ...previous,
      [key]: (previous[key] ?? []).filter((item) => item.id !== id),
    }));
  }

  // Offline-first outbox & Linear immediacy: flush the next queued message as soon as online and idle.
  createEffect(
    () =>
      [
        browserOnline(),
        props.model.assistantPending(),
        props.model.assistantContextLoading(),
        dispatchingQueue(),
        threadKey(),
        queuedMessages().length,
      ] as const,
    ([online, pending, loading, dispatching, key, count]) => {
      if (
        !online ||
        pending ||
        loading ||
        count === 0 ||
        dispatching ||
        !props.model.sendProjectMessage
      )
        return;
      const next = (queuedByThread()[key] ?? [])[0];
      if (!next) return;
      setDispatchingQueue(true);
      setQueuedByThread((previous) => ({
        ...previous,
        [key]: (previous[key] ?? []).slice(1),
      }));
      void props.model
        .sendProjectMessage(next.text)
        .then((sent) => {
          if (sent === false) {
            setQueuedByThread((previous) => ({
              ...previous,
              [key]: [next, ...(previous[key] ?? [])],
            }));
          }
        })
        .catch(() => {
          // Restore at front of outbox if dispatch failed before admission.
          setQueuedByThread((previous) => ({
            ...previous,
            [key]: [next, ...(previous[key] ?? [])],
          }));
        })
        .finally(() => {
          setDispatchingQueue(false);
        });
    },
  );

  const reviewTicketID = () => {
    const next = props.model.nextInboxItem?.();
    return next && next.target === "review" && next.ticketId ? next.ticketId : undefined;
  };

  async function handleSubmit(event: SubmitEvent) {
    const target = props.replyTarget;
    if (!target) {
      if ((!browserOnline() || props.model.assistantPending()) && props.model.sendProjectMessage) {
        event.preventDefault();
        const form = event.currentTarget as HTMLFormElement;
        const input = form.querySelector<HTMLTextAreaElement>('textarea[name="message"]');
        const queuedText = input ? readAttachmentContent(input).trim() : "";
        if (!queuedText) return;
        const key = threadKey();
        setQueuedByThread((previous) => ({
          ...previous,
          [key]: [...(previous[key] ?? []), { id: crypto.randomUUID(), text: queuedText }],
        }));
        form.reset();
        if (input) {
          input.value = "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return;
      }
      await props.model.sendConversationMessage(event);
      return;
    }
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const input = form.querySelector<HTMLTextAreaElement>('textarea[name="message"]');
    const customText = input ? readAttachmentContent(input).trim() : "";
    if (!customText && target.selectedOptionIds.length === 0) return;
    props.onClearReplyTarget?.();
    form.reset();
    await props.model.submitInterviewAnswer(target.entryID, target.question, {
      selectedOptionIds:
        target.question.type === "single-select" && customText ? [] : target.selectedOptionIds,
      customText,
    });
  }

  return (
    <>
      <Show when={queuedMessages().length > 0}>
        <div class="chat-queued-strip" role="status" aria-label="Queued messages">
          <span class="chat-queued-badge">
            {browserOnline() ? "Queued · sends next" : "Offline · sends when back online"}
          </span>
          <ul class="chat-queued-list">
            <For each={queuedMessages()} keyed={(item) => item.id}>
              {(item) => (
                <li class="chat-queued-item">
                  <span class="chat-queued-text">{item().text}</span>
                  <button
                    type="button"
                    class="chat-queued-remove"
                    aria-label="Remove queued message"
                    data-tip="Remove from queue"
                    data-tip-speed="quick"
                    onClick={() => removeQueued(item().id)}
                  >
                    <Icon name="close" />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
      <form
        class="agent-composer conversation-composer"
        data-drop-target={drop.dropTarget() ? "true" : undefined}
        onDragEnter={drop.onDragEnter}
        onDragOver={drop.onDragOver}
        onDragLeave={drop.onDragLeave}
        onDrop={drop.onDrop}
        onSubmit={(event) => void handleSubmit(event)}
        onReset={(event) => {
          const input = event.currentTarget.querySelector("textarea");
          queueMicrotask(() => {
            if (input) resizeComposer(input);
          });
        }}
      >
        <Show when={drop.dropTarget()}>
          <span class="composer-drop-hint" role="status">
            Drop Ticket to reference
          </span>
        </Show>
        <TextareaAttachments
          disabled={props.model.assistantContextLoading() || !props.model.selectedProject()}
          scopeKey={props.model.agentCommandScope("project-message")}
          privacy={props.model.assistantTicketID() ? "send" : "personal"}
        >
          <textarea
            rows={1}
            onKeyDown={composerKeyDown}
            onInput={(event) => resizeComposer(event.currentTarget)}
            ref={(element) => {
              chatTextarea = element;
              props.model.restoreMessageDraft(element, () =>
                props.model.agentCommandScope("project-message"),
              );
            }}
            name="message"
            aria-label={props.replyTarget ? "Custom interview answer" : "Message conversation"}
            placeholder={
              props.replyTarget
                ? props.replyTarget.question.type === "free-text"
                  ? props.replyTarget.question.placeholder || "Write your answer…"
                  : "Or type a custom answer or question…"
                : props.model.assistantPending()
                  ? "Queue your next message while the Agent responds…"
                  : props.model.conversationPlaceholder()
            }
            disabled={props.model.assistantContextLoading() || !props.model.selectedProject()}
          />
        </TextareaAttachments>
        <div class="agent-compose-toolbar">
          <ChatSkillPicker
            projectID={props.model.selectedProjectID()}
            workType="planning"
            scope={props.model.agentCommandScope("project-message")}
            disabled={props.model.assistantPending()}
          />
          <ChatObjectPicker
            tickets={props.model.ticketList()}
            reviewTicketID={reviewTicketID()}
            disabled={props.model.assistantContextLoading() || !props.model.selectedProject()}
          />
          <div class="composer-actions">
            <VoiceInputButton
              compact
              disabled={props.model.assistantContextLoading() || !props.model.selectedProject()}
              onTranscript={(transcript) => {
                if (chatTextarea) {
                  insertDictatedText(chatTextarea, transcript);
                  resizeComposer(chatTextarea);
                }
              }}
            />
            <button
              type="submit"
              class="agent-control primary"
              aria-label={props.model.assistantPending() ? "Queue message" : "Send message"}
              data-tip={props.model.assistantPending() ? "Queue next message" : "Send message"}
              data-tip-kbd="Enter"
              disabled={props.model.assistantContextLoading() || !props.model.selectedProject()}
            >
              <Icon name="send" />
              <span class="sr-only">{props.model.assistantPending() ? "Queue" : "Send"}</span>
            </button>
          </div>
        </div>
      </form>
    </>
  );
}

export function AssistantComposer(props: {
  model: AssistantPanelModel;
  ticketImplementationSelected: boolean;
  replyTarget?: InterviewReplyTarget | undefined;
  onClearReplyTarget?: () => void;
}) {
  // Seamlessly bind ANY open interview question to the ONE bottom composer (zero Pause/mode switch).
  const activeReplyTarget = createMemo<InterviewReplyTarget | undefined>(() => {
    if (props.replyTarget) return props.replyTarget;
    if (!props.model.pendingInterview()) return undefined;
    const entry = props.model.currentInterviewQuestion();
    if (!entry) return undefined;
    const question = conversationQuestion(entry);
    if (!question) return undefined;
    const ticketID = props.model.assistantTicketID();
    return {
      entryID: entry.id,
      question,
      selectedOptionIds: [],
      label: ticketID
        ? `Replying to ${ticketReference(ticketID)} question`
        : "Replying to question",
    };
  });

  // Decoupled Ticket context pill: shown ONLY when viewing a Ticket that differs from the current Chat thread.
  const viewingOtherTicket = createMemo(() => {
    if (activeReplyTarget()) return undefined;
    if (props.model.workspaceView() !== "ticket") return undefined;
    const selectedID = props.model.selectedTicketID();
    if (!selectedID || selectedID === props.model.assistantTicketID()) return undefined;
    const ticket = props.model.ticketList().find((candidate) => candidate.id === selectedID);
    return {
      id: selectedID,
      ref: ticketReference(selectedID),
      title: ticket?.title,
    };
  });

  const buildStatusLine = createMemo(() => {
    if (props.model.conversationMode() !== "build" || !props.model.threadChange()) return undefined;
    if (props.model.agent().stopPending) return "Stop saved · waiting for OpenCode confirmation";
    if (!props.model.agentViewLoaded()) return "Loading implementation…";
    if (props.model.agent().state === "idle" && !props.model.agentCanRun())
      return "Build unavailable";
    return buildAgentStatus(props.model.agent());
  });

  return (
    <div class={`agent-input-shell${activeReplyTarget() ? " interview-active" : ""}`}>
      <Show when={props.model.historicalCoding()}>
        <HistoricalCodingNotice model={props.model} />
      </Show>
      <Show when={!props.model.historicalCoding()}>
        {/* Only show explicit reply banner if user explicitly triggered custom reply with selections */}
        <Show when={props.replyTarget}>
          {(target) => (
            <div class="chat-composer-context-strip is-reply" role="status">
              <span class="chat-composer-context-label">{target().label}</span>
              <Show when={props.onClearReplyTarget}>
                <button
                  type="button"
                  class="chat-composer-context-action"
                  aria-label="Cancel custom answer"
                  onClick={() => props.onClearReplyTarget?.()}
                >
                  <Icon name="close" />
                </button>
              </Show>
            </div>
          )}
        </Show>

        <Show when={!props.replyTarget && viewingOtherTicket()}>
          {(ticket) => (
            <div class="chat-composer-context-strip is-viewing" role="status">
              <span class="chat-composer-context-label">
                Viewing <strong>{ticket().ref}</strong>
                <Show when={ticket().title}>
                  {(title) => <span class="chat-composer-context-title"> · {title()}</span>}
                </Show>
              </span>
              <button
                type="button"
                class="chat-composer-context-switch"
                onClick={() => props.model.openTicketThread(ticket().id)}
              >
                Switch to thread →
              </button>
            </div>
          )}
        </Show>

        <Show when={!activeReplyTarget() && !viewingOtherTicket() && buildStatusLine()}>
          {(status) => (
            <div class="chat-composer-context-strip is-build" role="status">
              <span class="chat-composer-context-label">{status()}</span>
              <Show when={props.model.agent().stopPending}>
                <button
                  type="button"
                  class="chat-composer-context-switch"
                  disabled={props.model.pending()}
                  onClick={() => void props.model.checkStopStatus()}
                >
                  Check status
                </button>
              </Show>
            </div>
          )}
        </Show>

        <div class="assistant-context-row">
          <AgentBlockers
            projectID={props.model.selectedProjectID()}
            mode={props.model.conversationMode()}
            settingsOpen={props.model.workspaceView() === "settings"}
            onSettings={props.model.openSettings}
            turn={
              props.model.preparingImplementation()
                ? undefined
                : props.model.conversationMode() === "build" && props.model.threadChange()
                  ? props.model.agent().turn
                  : props.model.conversation()?.turn
            }
          />
        </div>

        <Show
          when={
            props.model.restoredMessageScope() ===
            props.model.agentCommandScope(
              props.model.conversationMode() === "build" ? "change-prompt" : "project-message",
              props.model.conversationMode() === "build"
                ? props.model.threadChange()?.id
                : props.model.assistantTicketID(),
            )
          }
        >
          <p class="agent-activity-notice" role="status" aria-label="Message recovery">
            Previous send unconfirmed. Re-send unchanged text to check it.
          </p>
        </Show>

        <Show when={props.model.conversationMode() === "build"}>
          <BuildComposerSection model={props.model} />
        </Show>
        <Show when={props.model.conversationMode() !== "build"}>
          <ConversationComposerForm
            model={props.model}
            replyTarget={activeReplyTarget()}
            onClearReplyTarget={props.onClearReplyTarget}
          />
        </Show>
      </Show>
      <RunningTasksFooter
        projectID={props.model.selectedProjectID()}
        changes={props.model.changes()}
        tickets={props.model.ticketList()}
        excludeTicketID={props.model.assistantTicketID()}
        variant="chat"
        onOpenThread={(ticketID) => props.model.openTicketThread(ticketID)}
      />
    </div>
  );
}
