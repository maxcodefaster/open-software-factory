import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { Change, Ticket } from "../change/contracts";
import { Icon } from "../icon";
import type { InboxItem } from "../inbox/contracts";
import { ticketReference } from "../projects/ticket-content";
import type { AssistantPanelModel } from "./assistant-panel-model";

interface CompletedReceipt {
  readonly id: string;
  readonly ticketID?: string | undefined;
  readonly ref?: string | undefined;
  readonly label: string;
}

function inboxActionLabel(item: InboxItem): string {
  if (item.target === "review") return "Review";
  if (item.target === "coding") return "Open build";
  if (item.target === "conversation") return "Open thread";
  return "Open";
}

function inboxKindTag(item: InboxItem): string {
  if (item.target === "review") return "Ready for review";
  if (item.target === "coding") return "Build needs you";
  if (item.target === "conversation") return "Needs your reply";
  return "Needs you";
}

function isRunningChange(change: Change, projectID: string | undefined): boolean {
  if (!projectID || change.projectId !== projectID) return false;
  return (
    change.buildTurnState === "running" ||
    change.buildTurnState === "queued" ||
    change.state === "working" ||
    change.state === "verifying" ||
    change.state === "delivering"
  );
}

function buildStatusSummary(change: Change): string {
  if (change.state === "verifying") return "Verifying branch…";
  if (change.state === "delivering") return "Delivering changes…";
  if (change.buildTurnState === "queued") return "Queued for Coding Agent…";
  return "Coding Agent working…";
}

/**
 * Calm in-panel Thread & Needs-You Switcher (DeepSeek Super-agent Router pattern):
 * 1 Main Orchestrator + automatic Ticket/Build Worker Threads. Zero freeform side-chats.
 */
export function OrchestratorThreadSwitcher(props: {
  model: AssistantPanelModel;
  open: boolean;
  onClose: () => void;
}) {
  let panelRef: HTMLDivElement | undefined;
  let filterRef: HTMLInputElement | undefined;
  const [filterQuery, setFilterQuery] = createSignal("");
  // Linear stable-order principle: snapshot row order when opened so live background
  // sync never shifts items out from under the user's cursor while selecting.
  const [frozenTicketOrder, setFrozenTicketOrder] = createSignal<readonly string[]>([]);

  const runningBuilds = createMemo(() => {
    const projectID = props.model.selectedProjectID();
    const tickets = props.model.ticketList();
    return props.model
      .changes()
      .filter((change) => isRunningChange(change, projectID))
      .map((change) => ({
        change,
        ticket: tickets.find((candidate) => candidate.id === change.ticketId),
      }));
  });

  const allTicketThreads = createMemo<Ticket[]>(() => {
    const runningIDs = new Set(runningBuilds().map((entry) => entry.change.ticketId));
    const needsIDs = new Set(
      props.model
        .needsYouItems()
        .map((item) => item.ticketId)
        .filter((id): id is string => Boolean(id)),
    );
    const list = props.model
      .ticketList()
      .filter(
        (ticket) =>
          !ticket.trashedAt &&
          !ticket.convertedToEpicId &&
          ticket.state !== "done" &&
          ticket.state !== "cancelled" &&
          !runningIDs.has(ticket.id) &&
          !needsIDs.has(ticket.id),
      );
    const order = frozenTicketOrder();
    if (order.length === 0) return list.slice(0, 12);
    const rank = new Map(order.map((id, idx) => [id, idx]));
    return [...list].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999)).slice(0, 12);
  });

  const showFilter = createMemo(
    () =>
      props.model.needsYouItems().length + runningBuilds().length + allTicketThreads().length > 4,
  );

  const normalizedFilter = () => filterQuery().trim().toLowerCase();

  const matchesFilter = (title: string, ticketID?: string | null) => {
    const needle = normalizedFilter();
    if (!needle) return true;
    const ref = ticketID ? ticketReference(ticketID).toLowerCase() : "";
    return title.toLowerCase().includes(needle) || ref.includes(needle);
  };

  const filteredReadyToReview = createMemo(() =>
    props.model
      .needsYouItems()
      .filter(
        (item) =>
          item.target === "review" && matchesFilter(item.ticketTitle || item.title, item.ticketId),
      )
      .slice(0, 6),
  );

  const filteredNeedsYou = createMemo(() =>
    props.model
      .needsYouItems()
      .filter(
        (item) =>
          item.target !== "review" && matchesFilter(item.ticketTitle || item.title, item.ticketId),
      )
      .slice(0, 6),
  );

  const filteredRunning = createMemo(() =>
    runningBuilds().filter((entry) =>
      matchesFilter(entry.ticket?.title ?? "Active build", entry.change.ticketId),
    ),
  );

  const ticketThreads = createMemo<Ticket[]>(() =>
    allTicketThreads()
      .filter((ticket) => matchesFilter(ticket.title, ticket.id))
      .slice(0, 8),
  );

  createEffect(
    () => props.open,
    (isOpen) => {
      if (!isOpen || typeof window === "undefined") {
        setFilterQuery("");
        setFrozenTicketOrder([]);
        return;
      }
      setFrozenTicketOrder(allTicketThreads().map((ticket) => ticket.id));
      queueMicrotask(() => {
        if (showFilter() && filterRef?.isConnected) {
          filterRef.focus({ preventScroll: true });
        } else {
          panelRef
            ?.querySelector<HTMLButtonElement>(".chat-thread-row")
            ?.focus({ preventScroll: true });
        }
      });
      const onPointerDown = (event: PointerEvent) => {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (panelRef?.contains(target) || target.closest(".chat-header-switcher-anchor"))
        )
          return;
        props.onClose();
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          const trigger = panelRef?.parentElement?.querySelector<HTMLButtonElement>(
            ".chat-header-switcher-trigger",
          );
          props.onClose();
          queueMicrotask(() => trigger?.focus({ preventScroll: true }));
          return;
        }
        if (!panelRef) return;
        const rows = [...panelRef.querySelectorAll<HTMLButtonElement>(".chat-thread-row")];
        if (rows.length === 0) return;
        const active = document.activeElement;
        if (active === filterRef) {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            rows[0]?.focus({ preventScroll: true });
          } else if (event.key === "Enter" && rows.length > 0) {
            event.preventDefault();
            rows[0]?.click();
          }
          return;
        }
        const index = rows.indexOf(active as HTMLButtonElement);
        if (index < 0) return;
        if (event.key === "ArrowDown") {
          event.preventDefault();
          rows[(index + 1) % rows.length]?.focus({ preventScroll: true });
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          if (index === 0 && filterRef?.isConnected) {
            filterRef.focus({ preventScroll: true });
          } else {
            rows[(index - 1 + rows.length) % rows.length]?.focus({ preventScroll: true });
          }
        } else if (event.key === "Home") {
          event.preventDefault();
          rows[0]?.focus({ preventScroll: true });
        } else if (event.key === "End") {
          event.preventDefault();
          rows.at(-1)?.focus({ preventScroll: true });
        }
      };
      document.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("keydown", onKeyDown, true);
      return () => {
        document.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("keydown", onKeyDown, true);
      };
    },
  );

  return (
    <Show when={props.open}>
      <div
        ref={panelRef}
        class="chat-thread-switcher"
        role="dialog"
        aria-label="Threads and notifications"
      >
        <Show when={showFilter()}>
          <div class="chat-thread-filter">
            <input
              ref={filterRef}
              type="search"
              aria-label="Filter threads"
              placeholder="Filter threads…"
              value={filterQuery()}
              onInput={(event) => setFilterQuery(event.currentTarget.value)}
            />
          </div>
        </Show>

        <Show when={!normalizedFilter() || "orchestrator".includes(normalizedFilter())}>
          <button
            type="button"
            class="chat-thread-row is-main"
            data-active={!props.model.assistantTicketID() ? "true" : "false"}
            onClick={() => {
              props.model.returnToOrchestrator();
              props.onClose();
            }}
          >
            <span class="chat-thread-icon" aria-hidden="true">
              <Icon name="agent" />
            </span>
            <span class="chat-thread-meta">
              <strong>Orchestrator</strong>
              <small>{props.model.selectedProject()?.name ?? "Project router"}</small>
            </span>
            <Show when={!props.model.assistantTicketID()}>
              <span class="chat-thread-check" aria-hidden="true">
                <Icon name="check" />
              </span>
            </Show>
          </button>
        </Show>

        <Show when={filteredReadyToReview().length > 0}>
          <div class="chat-thread-group">
            <div class="chat-thread-group-label is-ready">
              Ready to review · {filteredReadyToReview().length}
            </div>
            <For each={filteredReadyToReview()} keyed={(item) => item.id}>
              {(item) => {
                const refCode = () => {
                  const id = item().ticketId;
                  return id ? ticketReference(id) : undefined;
                };
                const title = () => item().ticketTitle || item().title;
                return (
                  <div class="chat-thread-item-wrap">
                    <button
                      type="button"
                      class="chat-thread-row is-ready"
                      data-active={
                        item().ticketId && props.model.assistantTicketID() === item().ticketId
                          ? "true"
                          : "false"
                      }
                      onClick={() => {
                        props.onClose();
                        void props.model.openInboxItem(item(), false);
                      }}
                    >
                      <span class="chat-thread-dot is-ready" aria-hidden="true" />
                      <span class="chat-thread-meta">
                        <strong>
                          <Show when={refCode()}>
                            {(ref) => <span class="chat-thread-ref">{ref()}</span>}
                          </Show>
                          <span>{title()}</span>
                        </strong>
                        <small>Ready to review</small>
                      </span>
                    </button>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>

        <Show when={filteredNeedsYou().length > 0}>
          <div class="chat-thread-group">
            <div class="chat-thread-group-label is-attention">
              Needs you · {filteredNeedsYou().length}
            </div>
            <For each={filteredNeedsYou()} keyed={(item) => item.id}>
              {(item) => {
                const refCode = () => {
                  const id = item().ticketId;
                  return id ? ticketReference(id) : undefined;
                };
                const title = () => item().ticketTitle || item().title;
                return (
                  <div class="chat-thread-item-wrap">
                    <button
                      type="button"
                      class="chat-thread-row is-attention"
                      data-active={
                        item().ticketId && props.model.assistantTicketID() === item().ticketId
                          ? "true"
                          : "false"
                      }
                      onClick={() => {
                        props.onClose();
                        if (
                          item().ticketId &&
                          (item().target === "conversation" || item().target === "coding")
                        ) {
                          props.model.openTicketThread(item().ticketId ?? "");
                          return;
                        }
                        void props.model.openInboxItem(item(), false);
                      }}
                    >
                      <span class="chat-thread-dot is-amber" aria-hidden="true" />
                      <span class="chat-thread-meta">
                        <strong>
                          <Show when={refCode()}>
                            {(ref) => <span class="chat-thread-ref">{ref()}</span>}
                          </Show>
                          <span>{title()}</span>
                        </strong>
                        <small>{inboxKindTag(item())}</small>
                      </span>
                    </button>
                    <Show when={!item().needsAction}>
                      <button
                        type="button"
                        class="chat-thread-archive"
                        aria-label={`Archive ${title()}`}
                        title="Dismiss"
                        onClick={(event) => {
                          event.stopPropagation();
                          void props.model.archiveInboxItem(item());
                        }}
                      >
                        <Icon name="check" />
                      </button>
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>

        <Show when={filteredRunning().length > 0}>
          <div class="chat-thread-group">
            <div class="chat-thread-group-label">Working · {filteredRunning().length}</div>
            <For each={filteredRunning()} keyed={(entry) => entry.change.id}>
              {(entry) => (
                <button
                  type="button"
                  class="chat-thread-row"
                  data-active={
                    props.model.assistantTicketID() === entry().change.ticketId ? "true" : "false"
                  }
                  onClick={() => {
                    props.model.openTicketThread(entry().change.ticketId);
                    props.onClose();
                  }}
                >
                  <span class="chat-thread-dot is-running" aria-hidden="true" />
                  <span class="chat-thread-meta">
                    <strong>
                      <span class="chat-thread-ref">
                        {ticketReference(entry().change.ticketId)}
                      </span>
                      <span>{entry().ticket?.title ?? "Active build"}</span>
                    </strong>
                    <small>{buildStatusSummary(entry().change)}</small>
                  </span>
                </button>
              )}
            </For>
          </div>
        </Show>

        <Show when={ticketThreads().length > 0}>
          <div class="chat-thread-group">
            <div class="chat-thread-group-label">Ticket threads</div>
            <For each={ticketThreads()} keyed={(ticket) => ticket.id}>
              {(ticket) => (
                <button
                  type="button"
                  class="chat-thread-row"
                  data-active={props.model.assistantTicketID() === ticket().id ? "true" : "false"}
                  onClick={() => {
                    props.model.openTicketThread(ticket().id);
                    props.onClose();
                  }}
                >
                  <span class="chat-thread-dot" aria-hidden="true" />
                  <span class="chat-thread-meta">
                    <strong>
                      <span class="chat-thread-ref">{ticketReference(ticket().id)}</span>
                      <span>{ticket().title}</span>
                    </strong>
                  </span>
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
    </Show>
  );
}

/**
 * Compact 1:1 Interactive Action Cards projected inside the Main Orchestrator stream:
 * - Surfaces active Needs-You items and live Running Builds with explicit thread refs (TCK-14 ↗).
 * - Automatically collapses resolved/handled items into calm 1-line receipts so the stream stays uncluttered.
 */
export function OrchestratorActionCards(props: { model: AssistantPanelModel }) {
  const [localReceipts, setLocalReceipts] = createSignal<CompletedReceipt[]>([]);
  const knownActive = new Map<string, { ticketID?: string | undefined; title: string }>();
  let trackedProjectID = props.model.selectedProjectID();

  createEffect(
    () => [props.model.selectedProjectID(), props.model.needsYouItems()] as const,
    ([projectID, items]) => {
      if (projectID !== trackedProjectID) {
        knownActive.clear();
        trackedProjectID = projectID;
      }
      const currentIDs = new Set(items.map((item) => item.id));
      for (const [id, previous] of knownActive.entries()) {
        if (!currentIDs.has(id)) {
          knownActive.delete(id);
          const ref = previous.ticketID ? ticketReference(previous.ticketID) : undefined;
          const label = ref ? `${ref} · ${previous.title}` : previous.title;
          if (props.model.recordCompletedReceipt) {
            props.model.recordCompletedReceipt({
              id,
              ticketId: previous.ticketID ?? null,
              ref: ref ?? null,
              label,
            });
          } else {
            setLocalReceipts((existing) =>
              [
                {
                  id,
                  ticketID: previous.ticketID,
                  ref,
                  label,
                },
                ...existing.filter((entry) => entry.id !== id),
              ].slice(0, 3),
            );
          }
        }
      }
      for (const item of items) {
        knownActive.set(item.id, {
          ticketID: item.ticketId ?? undefined,
          title: item.ticketTitle || item.title,
        });
      }
    },
  );

  const receipts = createMemo<CompletedReceipt[]>(() => {
    const persisted = props.model.completedReceipts?.();
    if (persisted) {
      return persisted.slice(0, 3).map((entry) => ({
        id: entry.id,
        ticketID: entry.ticketId ?? undefined,
        ref: entry.ref ?? undefined,
        label: entry.label,
      }));
    }
    return localReceipts();
  });

  const runningBuilds = createMemo(() => {
    const projectID = props.model.selectedProjectID();
    const tickets = props.model.ticketList();
    return props.model
      .changes()
      .filter((change) => isRunningChange(change, projectID))
      .map((change) => ({
        change,
        ticket: tickets.find((candidate) => candidate.id === change.ticketId),
      }));
  });

  const visibleItems = () => props.model.needsYouItems().slice(0, 4);
  const overflowCount = () => Math.max(0, props.model.needsYouItems().length - 4);
  const hasAnything = () =>
    visibleItems().length > 0 || runningBuilds().length > 0 || receipts().length > 0;

  return (
    <Show when={!props.model.assistantTicketID() && hasAnything()}>
      <section class="orchestrator-action-stream" aria-label="Active work and decisions">
        <For each={visibleItems()} keyed={(item) => item.id}>
          {(item) => {
            const ticketID = () => item().ticketId ?? undefined;
            const title = () => item().ticketTitle || item().title;
            return (
              <article class="orchestrator-action-card is-attention">
                <header class="orchestrator-action-card-head">
                  <span class="orchestrator-action-kind">
                    <span class="chat-thread-dot is-amber" aria-hidden="true" />
                    <span>{inboxKindTag(item())}</span>
                  </span>
                  <Show when={ticketID()}>
                    {(id) => (
                      <button
                        type="button"
                        class="orchestrator-action-thread-link"
                        title={`Open ${ticketReference(id())} thread`}
                        onClick={() => props.model.openTicketThread(id())}
                      >
                        <span>{ticketReference(id())}</span>
                        <span aria-hidden="true">↗</span>
                      </button>
                    )}
                  </Show>
                </header>
                <p class="orchestrator-action-card-title">{title()}</p>
                <Show when={item().preview && item().preview !== title()}>
                  <p class="orchestrator-action-card-summary">{item().preview}</p>
                </Show>
                <div class="orchestrator-action-card-footer">
                  <button
                    type="button"
                    class="orchestrator-action-primary"
                    onClick={() => {
                      const id = ticketID();
                      if (id && (item().target === "conversation" || item().target === "coding")) {
                        props.model.openTicketThread(id);
                        return;
                      }
                      void props.model.openInboxItem(item(), false);
                    }}
                  >
                    {inboxActionLabel(item())}
                  </button>
                  <Show when={ticketID()}>
                    {(id) => (
                      <button
                        type="button"
                        class="orchestrator-action-secondary"
                        onClick={() => props.model.selectTicket(id())}
                      >
                        Spec
                      </button>
                    )}
                  </Show>
                  <Show when={!item().needsAction}>
                    <button
                      type="button"
                      class="orchestrator-action-dismiss"
                      aria-label={`Dismiss ${title()}`}
                      title="Mark done"
                      onClick={() => void props.model.archiveInboxItem(item())}
                    >
                      <Icon name="check" />
                    </button>
                  </Show>
                </div>
              </article>
            );
          }}
        </For>

        <Show when={overflowCount() > 0}>
          <p class="orchestrator-action-overflow">+{overflowCount()} more waiting in thread menu</p>
        </Show>

        <For each={runningBuilds()} keyed={(entry) => entry.change.id}>
          {(entry) => {
            const refCode = () => ticketReference(entry().change.ticketId);
            return (
              <article class="orchestrator-action-card is-running">
                <header class="orchestrator-action-card-head">
                  <span class="orchestrator-action-kind">
                    <span class="chat-thread-dot is-running" aria-hidden="true" />
                    <span>Building</span>
                  </span>
                  <button
                    type="button"
                    class="orchestrator-action-thread-link"
                    title={`Inspect ${refCode()} build thread`}
                    onClick={() => props.model.openTicketThread(entry().change.ticketId)}
                  >
                    <span>{refCode()}</span>
                    <span aria-hidden="true">↗</span>
                  </button>
                </header>
                <p class="orchestrator-action-card-title">
                  {entry().ticket?.title ?? "Ticket implementation"}
                </p>
                <div class="orchestrator-action-card-footer">
                  <button
                    type="button"
                    class="orchestrator-action-secondary"
                    onClick={() => props.model.openTicketThread(entry().change.ticketId)}
                  >
                    Open build thread
                  </button>
                  <button
                    type="button"
                    class="orchestrator-action-secondary"
                    onClick={() => props.model.selectTicket(entry().change.ticketId)}
                  >
                    Spec
                  </button>
                </div>
              </article>
            );
          }}
        </For>

        <For each={receipts()} keyed={(entry) => entry.id}>
          {(receipt) => (
            <div class="orchestrator-action-receipt" role="status">
              <span class="orchestrator-receipt-check" aria-hidden="true">
                <Icon name="check" />
              </span>
              <span class="orchestrator-receipt-label">{receipt().label}</span>
              <Show when={receipt().ticketID}>
                {(id) => (
                  <button
                    type="button"
                    class="orchestrator-receipt-link"
                    onClick={() => props.model.openTicketThread(id())}
                  >
                    Thread ↗
                  </button>
                )}
              </Show>
            </div>
          )}
        </For>
      </section>
    </Show>
  );
}
