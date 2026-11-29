import { Show, untrack } from "solid-js";
import { Icon } from "../icon";
import { ticketReference } from "../projects/ticket-content";
import { ChangeWriterStatus } from "../writer-status";
import { AssistantComposer } from "./assistant-composer";
import type { AssistantPanelModel } from "./assistant-panel-model";
import { AssistantStatusNotices } from "./assistant-status-notices";
import { AssistantThread } from "./assistant-thread";
import { OrchestratorPulseBar } from "./orchestrator-objects";
import { TicketInlineCard } from "./ticket-inline-cards";
import { WindowHeader } from "./window-header";

export type { AssistantPanelModel } from "./assistant-panel-model";

export function AssistantPanel(props: {
  model: AssistantPanelModel;
  surface: "full" | "ticket";
  split?: boolean | undefined;
  onToggleExpand?: (() => void) | undefined;
  onSwap?: (() => void) | undefined;
  onCloseWindow?: () => void;
  onHeaderContextMenu?: (event: MouseEvent) => void;
}) {
  // The model identity is stable; its accessors retain live state.
  const model = untrack(() => props.model);
  const ticketImplementationSelected = () =>
    Boolean(
      model.assistantTicketID() && model.assistantTicketID() === model.selectedChange()?.ticketId,
    );
  const currentTicket = () => {
    const detailed = model.detail()?.ticket;
    if (detailed) return detailed;
    const id = model.assistantTicketID();
    return id ? model.ticketList().find((candidate) => candidate.id === id) : undefined;
  };
  const artifactClosed = () => props.surface === "ticket" && model.ticketArtifactMode() === "none";

  const ticketRef = () => {
    const id = currentTicket()?.id ?? model.assistantTicketID();
    return id ? ticketReference(id) : "Ticket";
  };

  return (
    <section
      class={`agent-panel chat-surface chat-surface-${props.surface}`}
      role={props.surface === "ticket" ? "complementary" : "region"}
      aria-label={props.surface === "ticket" ? "Ticket chat" : "Project chat"}
      ref={model.agentPanelElement}
    >
      <WindowHeader
        slot="chat"
        icon="agent"
        title={props.surface === "ticket" ? `${ticketRef()} · Chat` : "Factory Assistant"}
        subtitle={
          props.surface === "ticket"
            ? artifactClosed()
              ? currentTicket()?.title
              : undefined
            : model.selectedProject()?.name
        }
        actions={
          <>
            <Show when={artifactClosed()}>
              <button
                type="button"
                class="workspace-action"
                onClick={model.openTicketDocument}
                title="Open full Ticket spec"
              >
                <Icon name="ticket" />
                <span>Spec</span>
              </button>
            </Show>
            <Show when={props.onToggleExpand}>
              {(onToggleExpand) => (
                <button
                  type="button"
                  class="bare-icon window-utility-button"
                  aria-label={props.split ? "Expand chat to full width" : "Dock chat as side panel"}
                  title={props.split ? "Expand to full width" : "Dock as side panel"}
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
          </>
        }
        split={props.split}
        draggable={false}
        onSwap={undefined}
        onClose={() => {
          if (props.onCloseWindow) props.onCloseWindow();
          else model.collapseTicketChat();
        }}
        closeLabel={
          props.surface === "ticket" && !artifactClosed()
            ? "Hide Ticket chat"
            : props.surface === "ticket"
              ? "Close Ticket"
              : "Close Assistant"
        }
        onContextMenu={props.onHeaderContextMenu}
      />

      <div class="chat-reading-frame">
        <Show
          when={
            props.surface === "full" &&
            !model.assistantTicketID() &&
            model.visibleConversation().length > 0 &&
            model.ticketList().length > 0
          }
        >
          <OrchestratorPulseBar model={model} />
        </Show>

        <Show when={artifactClosed()}>
          <TicketInlineCard model={model} />
        </Show>

        <AssistantStatusNotices model={model} />

        <Show when={model.canDevelopProject() && ticketImplementationSelected()}>
          <ChangeWriterStatus
            changeID={model.selectedChange()?.id}
            active={model.agentOpen()}
            onStatus={(changeID, view) => {
              model.setCodingWriter({ changeID, view });
            }}
          />
        </Show>

        <AssistantThread model={model} />

        <AssistantComposer
          model={model}
          ticketImplementationSelected={ticketImplementationSelected()}
        />
      </div>
    </section>
  );
}
