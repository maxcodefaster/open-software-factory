import { For, Show } from "solid-js";
import type { Ticket } from "./change/contracts";

export function TrashWorkspace(props: {
  tickets: readonly Ticket[];
  pending: boolean;
  onOpen(id: string): void;
  onRestore(id: string): void;
  onRetry(id: string): void;
  hasMore?: boolean;
  onShowMore?(): void;
}) {
  return (
    <section class="trash-workspace" aria-label="Trash">
      <header class="model-settings-heading">
        <div>
          <h2 class="sr-only">Trash</h2>
          <small>
            Restore tickets without restarting work. Workspace files and history are safe.
          </small>
        </div>
      </header>
      <Show
        when={props.tickets.length}
        fallback={<p class="model-settings-body">Trash is empty.</p>}
      >
        <div class="model-settings-body">
          <For each={props.tickets}>
            {(ticket) => (
              <div class="trash-ticket-row">
                <button
                  type="button"
                  class="trash-ticket-title"
                  onClick={() => props.onOpen(ticket.id)}
                >
                  {ticket.title}
                </button>
                <Show when={ticket.trashStopPending}>
                  <small role="status">Stopping work…</small>
                </Show>
                <Show when={ticket.trashError}>
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={props.pending}
                    onClick={() => props.onRetry(ticket.id)}
                  >
                    Retry stop
                  </button>
                </Show>
                <button
                  type="button"
                  class="quiet-button"
                  disabled={props.pending || Boolean(ticket.trashStopPending)}
                  onClick={() => props.onRestore(ticket.id)}
                >
                  Restore
                </button>
              </div>
            )}
          </For>
          <Show when={props.hasMore && props.onShowMore}>
            <button type="button" class="quiet-button trash-show-more" onClick={props.onShowMore}>
              Show more removed Tickets
            </button>
          </Show>
        </div>
      </Show>
    </section>
  );
}
