import { createEffect, createSignal, Show, untrack } from "solid-js";
import { Icon } from "../icon";
import { ticketReference } from "../projects/ticket-content";
import { ChangeWriterStatus } from "../writer-status";
import { AssistantComposer } from "./assistant-composer";
import type { AssistantPanelModel, InterviewReplyTarget } from "./assistant-panel-model";
import { AssistantThread } from "./assistant-thread";
import { OrchestratorThreadSwitcher } from "./orchestrator-chrome";

export type { AssistantPanelModel, InterviewReplyTarget } from "./assistant-panel-model";

/**
 * Radical 3-Zone DeepSeek Super-agent Chat Panel:
 * 1. Minimal single-line header (Orchestrator ▾ + conditional Waiting/Running pill, or ← TCK-14)
 * 2. Clean stream (projected 1:1 compact action cards + messages + 1-click interviews)
 * 3. ONE pure bottom composer (zero duplicate inputs, single contextual strip above)
 */
export function AssistantPanel(props: {
  model: AssistantPanelModel;
  surface?: "full" | "ticket" | undefined;
  split?: boolean | undefined;
  onToggleExpand?: (() => void) | undefined;
  onSwap?: (() => void) | undefined;
  onCloseWindow?: () => void;
  onHeaderContextMenu?: (event: MouseEvent) => void;
}) {
  const model = untrack(() => props.model);
  const [switcherOpen, setSwitcherOpen] = createSignal(false);
  const [replyTarget, setReplyTarget] = createSignal<InterviewReplyTarget | undefined>(undefined);

  const threadTicketID = () => model.assistantTicketID();
  const threadTicket = () => {
    const id = threadTicketID();
    if (!id) return undefined;
    if (model.detail()?.ticket.id === id) return model.detail()?.ticket;
    return model.ticketList().find((candidate) => candidate.id === id);
  };
  const threadTicketRef = () => {
    const id = threadTicketID();
    return id ? ticketReference(id) : undefined;
  };
  const ticketImplementationSelected = () =>
    Boolean(threadTicketID() && threadTicketID() === model.threadChange()?.ticketId);

  createEffect(
    () => [model.assistantKey(), model.pendingInterview()] as const,
    ([, pending]) => {
      if (!pending) setReplyTarget(undefined);
    },
  );

  function focusComposer() {
    queueMicrotask(() => {
      const textarea = model.agentPanelElement?.querySelector<HTMLTextAreaElement>(
        'textarea[name="message"]:not(:disabled)',
      );
      textarea?.focus({ preventScroll: true });
    });
  }

  function handleRequestCustomReply(target: InterviewReplyTarget) {
    setReplyTarget(target);
    focusComposer();
  }

  return (
    <section
      class={`agent-panel chat-surface${threadTicketID() ? " chat-surface-ticket" : " chat-surface-full"}`}
      aria-label={threadTicketID() ? `${threadTicketRef()} thread` : "Orchestrator chat"}
      ref={(element) => {
        model.agentPanelElement = element;
      }}
    >
      {/* Zone 1: Ultra-Minimal Single-Line Header */}
      <div
        class="desktop-pane-header chat-unified-header"
        role="toolbar"
        aria-label="Chat controls"
        draggable="false"
        onContextMenu={props.onHeaderContextMenu}
      >
        <div class="chat-header-left chat-header-switcher-anchor">
          <Show
            when={threadTicketID()}
            fallback={
              <>
                <button
                  type="button"
                  class="chat-header-switcher-trigger"
                  aria-expanded={switcherOpen() ? "true" : "false"}
                  aria-haspopup="dialog"
                  onClick={() => setSwitcherOpen((open) => !open)}
                >
                  <span class="chat-header-sparkle" aria-hidden="true">
                    <Icon name="agent" />
                  </span>
                  <span class="chat-header-title">Orchestrator</span>
                  <span class="chat-header-chevron" aria-hidden="true">
                    <Icon name="chevron" />
                  </span>
                </button>
                <Show when={model.needsYouItems().some((item) => item.target === "review")}>
                  <button
                    type="button"
                    class="chat-header-status-pill is-ready"
                    aria-label={`${model.needsYouItems().filter((item) => item.target === "review").length} ready to review`}
                    data-tip="Ready to review"
                    data-tip-speed="quick"
                    onClick={() => setSwitcherOpen((open) => !open)}
                  >
                    <span class="chat-thread-dot is-ready" aria-hidden="true" />
                    <span>
                      {model.needsYouItems().filter((item) => item.target === "review").length}
                    </span>
                  </button>
                </Show>
                <Show when={model.needsYouItems().some((item) => item.target !== "review")}>
                  <button
                    type="button"
                    class="chat-header-status-pill is-waiting"
                    aria-label={`${model.needsYouItems().filter((item) => item.target !== "review").length} waiting on you`}
                    data-tip="Needs your input"
                    data-tip-speed="quick"
                    onClick={() => setSwitcherOpen((open) => !open)}
                  >
                    <span class="chat-thread-dot is-amber" aria-hidden="true" />
                    <span>
                      {model.needsYouItems().filter((item) => item.target !== "review").length}
                    </span>
                  </button>
                </Show>
                <Show when={model.runningBuildCount() > 0}>
                  <button
                    type="button"
                    class="chat-header-status-pill is-running"
                    aria-label={`${model.runningBuildCount()} working`}
                    data-tip="Working"
                    data-tip-speed="quick"
                    onClick={() => setSwitcherOpen((open) => !open)}
                  >
                    <span class="chat-thread-dot is-running" aria-hidden="true" />
                    <span>{model.runningBuildCount()}</span>
                  </button>
                </Show>
              </>
            }
          >
            {(id) => (
              <>
                <button
                  type="button"
                  class="chat-header-back"
                  data-tip="Back to Orchestrator"
                  data-tip-speed="quick"
                  onClick={() => {
                    setSwitcherOpen(false);
                    model.returnToOrchestrator();
                  }}
                >
                  <span aria-hidden="true">←</span>
                  <span class="chat-header-back-ref">{threadTicketRef()}</span>
                </button>
                <button
                  type="button"
                  class="chat-header-spec-link"
                  data-tip={threadTicket()?.title ?? "Open Ticket specification"}
                  data-tip-speed="quick"
                  onClick={() => model.selectTicket(id())}
                >
                  <span>Spec</span>
                  <span aria-hidden="true">↗</span>
                </button>
              </>
            )}
          </Show>
        </div>

        <div class="chat-header-right">
          <Show when={props.onToggleExpand}>
            {(onToggleExpand) => (
              <button
                type="button"
                class="bare-icon window-utility-button"
                aria-label={props.split ? "Expand chat to full width" : "Dock chat as side panel"}
                data-tip={props.split ? "Expand to full width" : "Dock as side panel"}
                data-tip-speed="quick"
                onClick={() => onToggleExpand()()}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <Show
                    when={!props.split}
                    fallback={<path d="M15 4h5v5m0-5-6 6M9 20H4v-5m0 5 6-6" />}
                  >
                    <path d="M14 10h5V5m-5 5 6-6M10 14H5v5m5-5-6 6" />
                  </Show>
                </svg>
              </button>
            )}
          </Show>
          <button
            type="button"
            class="bare-icon window-utility-button"
            aria-label="Close Assistant"
            data-tip="Close Assistant"
            data-tip-kbd="⌘J"
            onClick={() => {
              if (props.onCloseWindow) props.onCloseWindow();
              else model.collapseTicketChat();
            }}
          >
            <Icon name="close" />
          </button>
        </div>

        <OrchestratorThreadSwitcher
          model={model}
          open={switcherOpen()}
          onClose={() => setSwitcherOpen(false)}
        />
      </div>

      {/* Background writer status sync without visual banner noise */}
      <Show when={model.canDevelopProject() && ticketImplementationSelected()}>
        <div class="sr-only" aria-hidden="true">
          <ChangeWriterStatus
            changeID={model.threadChange()?.id}
            active={model.agentOpen()}
            onStatus={(changeID, view) => {
              model.setCodingWriter({ changeID, view });
            }}
          />
        </div>
      </Show>

      {/* Zone 2 & Zone 3: Clean Stream + ONE Pure Unified Composer */}
      <div class="chat-reading-frame">
        <AssistantThread model={model} onRequestCustomReply={handleRequestCustomReply} />

        <AssistantComposer
          model={model}
          ticketImplementationSelected={ticketImplementationSelected()}
          replyTarget={replyTarget()}
          onClearReplyTarget={() => setReplyTarget(undefined)}
        />
      </div>
    </section>
  );
}
