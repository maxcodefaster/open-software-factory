import { For, Show } from "solid-js";
import { ticketReference } from "../projects/ticket-content";
import type { AssistantPanelModel } from "./assistant-panel-model";
import {
  resolveTicketCardChecksSummary,
  resolveTicketCardPrimaryAction,
  resolveTicketCardStage,
  summarizeTicketCopy,
  TICKET_CARD_STAGES,
  type TicketCardPrimaryAction,
} from "./ticket-inline-card-state";

export {
  resolveTicketCardChecksSummary,
  resolveTicketCardPrimaryAction,
  resolveTicketCardStage,
  TICKET_CARD_STAGES,
  type TicketCardPrimaryAction,
  type TicketCardStage,
  ticketCardStageLabel,
} from "./ticket-inline-card-state";

export function TicketInlineCard(props: { model: AssistantPanelModel }) {
  const ticket = () => {
    const detailed = props.model.detail()?.ticket;
    if (detailed) return detailed;
    const id = props.model.assistantTicketID();
    return id ? props.model.ticketList().find((candidate) => candidate.id === id) : undefined;
  };

  const stage = () =>
    resolveTicketCardStage({
      ticket: ticket(),
      change: props.model.selectedChange(),
      delivery: props.model.delivery(),
    });

  const stageIndex = () => TICKET_CARD_STAGES.findIndex((entry) => entry.id === stage());

  const summary = () => summarizeTicketCopy(props.model.latestRequirement(), ticket());

  const statusLine = () =>
    resolveTicketCardChecksSummary({
      ticket: ticket(),
      change: props.model.selectedChange(),
      delivery: props.model.delivery(),
      buildInProgress: props.model.agentTurnBusy(),
    });

  const primaryAction = () =>
    resolveTicketCardPrimaryAction({
      ticket: ticket(),
      detail: props.model.detail(),
      latestRevisionID: props.model.latestRevision()?.id,
      change: props.model.selectedChange(),
      delivery: props.model.delivery(),
      canDevelop: props.model.canDevelopProject(),
      pending: props.model.pending(),
      assistantPending: props.model.assistantPending(),
      buildInProgress: props.model.agentTurnBusy(),
      codingPause: Boolean(props.model.agent().codingPause),
      modelRelayConfigured: props.model.modelRelayConfigured(),
    });

  function runPrimaryAction(action: TicketCardPrimaryAction) {
    if (action.id === "implement") {
      const revisionID = props.model.latestRevision()?.id;
      if (revisionID) void props.model.implementTicket(revisionID);
    } else if (action.id === "deliver") {
      const changeID = props.model.selectedChange()?.id;
      if (changeID) void props.model.approveDelivery(changeID);
    } else if (action.id === "retry-review") {
      const changeID = props.model.selectedChange()?.id;
      if (changeID) void props.model.retryReview(changeID);
    }
  }

  return (
    <Show when={ticket()}>
      {(current) => (
        <aside class="ticket-inline-card" aria-label="Ticket summary">
          <div class="ticket-inline-card-top">
            <span class="ticket-inline-ref">{ticketReference(current().id)}</span>
            <ol class="ticket-inline-stages" aria-label="Ticket stage">
              <For each={TICKET_CARD_STAGES}>
                {(step, index) => {
                  const state = () =>
                    index() < stageIndex()
                      ? "done"
                      : index() === stageIndex()
                        ? "active"
                        : "upcoming";
                  return (
                    <li
                      class="ticket-inline-stage"
                      data-state={state()}
                      aria-current={state() === "active" ? "step" : undefined}
                    >
                      <span class="ticket-inline-stage-dot" aria-hidden="true" />
                      <span>{step.label}</span>
                    </li>
                  );
                }}
              </For>
            </ol>
          </div>

          <Show when={summary() || statusLine()}>
            <div class="ticket-inline-copy">
              <Show when={summary()}>
                {(text) => <p class="ticket-inline-summary">{text()}</p>}
              </Show>
              <Show when={statusLine()}>
                {(line) => <p class="ticket-inline-status">{line()}</p>}
              </Show>
            </div>
          </Show>

          <div class="ticket-inline-actions">
            <Show when={primaryAction()}>
              {(action) => (
                <button
                  type="button"
                  class="primary-button ticket-inline-primary"
                  disabled={action().disabled}
                  title={action().title}
                  onClick={() => runPrimaryAction(action())}
                >
                  {action().label}
                </button>
              )}
            </Show>
            <div class="ticket-inline-links">
              <button
                type="button"
                class="workspace-action"
                onClick={() => props.model.openTicketDocument()}
              >
                <span>Open Ticket</span>
                <span aria-hidden="true">↗</span>
              </button>
              <Show when={props.model.hasTicketPreview()}>
                <button
                  type="button"
                  class="workspace-action"
                  onClick={() => void props.model.openTicketPreview()}
                >
                  <span>Preview</span>
                  <span aria-hidden="true">↗</span>
                </button>
              </Show>
              <Show when={props.model.hasTicketIDE()}>
                <button
                  type="button"
                  class="workspace-action"
                  onClick={() => void props.model.openTicketIDE()}
                >
                  <span>IDE</span>
                  <span aria-hidden="true">↗</span>
                </button>
              </Show>
            </div>
          </div>
        </aside>
      )}
    </Show>
  );
}
