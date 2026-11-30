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

function naturalInboxBroadcastCopy(item: InboxItem, title: string): string {
  const ref = item.ticketId ? ` (${ticketReference(item.ticketId)})` : "";
  const german = /[äöüßÄÖÜ]|\b(?:und|der|die|das|für|mit|nicht|bitte|oder|eine|einen)\b/i.test(
    title,
  );
  if (item.target === "review") {
    return german
      ? `${title}${ref} ist fertig zur Prüfung — schau gern kurz drüber.`
      : `${title}${ref} is ready for a quick review — want to take a look?`;
  }
  if (item.target === "coding") {
    return german
      ? `Kurzer Stopp bei ${title}${ref} — der Build braucht dein OK, bevor es weitergeht.`
      : `Quick check-in on ${title}${ref} — the build needs your input to continue.`;
  }
  if (item.target === "conversation") {
    return german
      ? `Ich hab noch eine kurze Frage zu ${title}${ref}, bevor wir die Spec festzurren.`
      : `Quick question on ${title}${ref} before we lock down the spec.`;
  }
  return german
    ? `${title}${ref} steht bereit — magst du kurz reinschauen?`
    : `${title}${ref} needs a quick look when you have a moment.`;
}

function inboxKindTag(item: InboxItem): string {
  if (item.target === "review") return "Ready for review";
  if (item.target === "coding") return "Build needs you";
  if (item.target === "conversation") return "Needs your reply";
  return "Ready for review";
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
              <small>{props.model.selectedProject()?.name ?? "Project assistant"}</small>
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

  // Exclude any waiting Ticket that already has a persisted workerBroadcast message in the stream.
  const persistedBroadcastTicketIDs = createMemo(() => {
    const ids = new Set<string>();
    for (const entry of props.model.conversation()?.entries ?? []) {
      const broadcast = entry.payload?.["workerBroadcast"] as
        | { ticketId?: unknown; gate?: unknown }
        | undefined;
      if (broadcast && typeof broadcast.ticketId === "string" && broadcast.gate !== "delivered") {
        ids.add(broadcast.ticketId);
      }
    }
    return ids;
  });

  const filteredItems = createMemo(() =>
    props.model
      .needsYouItems()
      .filter((item) => !item.ticketId || !persistedBroadcastTicketIDs().has(item.ticketId)),
  );
  const visibleItems = createMemo(() => filteredItems().slice(0, 4));
  const overflowCount = () => Math.max(0, filteredItems().length - 4);
  const hasAnything = () => visibleItems().length > 0 || receipts().length > 0;

  return (
    <Show when={!props.model.assistantTicketID() && hasAnything()}>
      <section
        class="orchestrator-action-stream orchestrator-broadcast-stream"
        aria-label="Thread updates"
      >
        <For each={visibleItems()} keyed={(item) => item.id}>
          {(item) => {
            const ticketID = () => item().ticketId ?? undefined;
            const title = () => item().ticketTitle || item().title;
            const isReview = () => item().target === "review" || item().target === "ticket";
            const ctaLabel = () => (isReview() ? "Review →" : "Reply →");
            const openAction = () => {
              const id = ticketID();
              if (id && (item().target === "conversation" || item().target === "coding")) {
                props.model.openTicketThread(id);
                return;
              }
              void props.model.openInboxItem(item(), false);
            };
            return (
              <button
                type="button"
                class={`agent-message assistant orchestrator-broadcast-bubble${isReview() ? " is-ready" : " is-attention"}`}
                onClick={openAction}
              >
                <span class="orchestrator-broadcast-eyebrow">
                  <span
                    class={`chat-thread-dot ${isReview() ? "is-ready" : "is-amber"}`}
                    aria-hidden="true"
                  />
                  <Show when={ticketID()}>
                    {(id) => (
                      <span class="orchestrator-broadcast-ref">{ticketReference(id())}</span>
                    )}
                  </Show>
                  <span class="orchestrator-broadcast-state">{inboxKindTag(item())}</span>
                </span>
                <span class="orchestrator-broadcast-body">
                  {naturalInboxBroadcastCopy(item(), title())}
                </span>
                <span class="orchestrator-broadcast-cta">{ctaLabel()}</span>
              </button>
            );
          }}
        </For>

        <Show when={overflowCount() > 0}>
          <p class="orchestrator-broadcast-overflow">
            +{overflowCount()} more in Orchestrator menu
          </p>
        </Show>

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
                    Open thread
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

export interface RunningTaskEntry {
  readonly id: string;
  readonly ticketId: string;
  readonly ref: string;
  readonly title: string;
  readonly summary: string;
}

/**
 * Quiet Claude-Code / Codex-style Running Tasks footer docked BELOW the composer
 * (used under both the Chat Composer and the Home Brain-Dump Composer).
 * Hidden completely when idle; excludes the currently open thread to prevent double spinners.
 */
export function RunningTasksFooter(props: {
  projectID: string | undefined;
  changes: readonly Change[];
  tickets: readonly Ticket[];
  excludeTicketID?: string | undefined;
  variant?: "chat" | "home";
  onOpenThread: (ticketID: string) => void;
}) {
  const [expanded, setExpanded] = createSignal(false);
  let containerRef: HTMLDivElement | undefined;

  const runningTasks = createMemo<RunningTaskEntry[]>(() => {
    const projectID = props.projectID;
    if (!projectID) return [];
    const excluded = props.excludeTicketID;
    return props.changes
      .filter((change) => isRunningChange(change, projectID) && change.ticketId !== excluded)
      .map((change) => {
        const ticket = props.tickets.find((candidate) => candidate.id === change.ticketId);
        return {
          id: change.id,
          ticketId: change.ticketId,
          ref: ticketReference(change.ticketId),
          title: ticket?.title ?? "Ticket implementation",
          summary: buildStatusSummary(change),
        };
      });
  });

  createEffect(
    () => [expanded(), runningTasks().length] as const,
    ([isOpen, count]) => {
      if (count === 0 && isOpen) {
        setExpanded(false);
        return;
      }
      if (!isOpen) return;
      const handlePointerDown = (event: PointerEvent) => {
        if (containerRef && event.target instanceof Node && !containerRef.contains(event.target)) {
          setExpanded(false);
        }
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          setExpanded(false);
        }
      };
      window.addEventListener("pointerdown", handlePointerDown);
      window.addEventListener("keydown", handleKeyDown, true);
      return () => {
        window.removeEventListener("pointerdown", handlePointerDown);
        window.removeEventListener("keydown", handleKeyDown, true);
      };
    },
  );

  const label = () => {
    const tasks = runningTasks();
    if (tasks.length === 0) return "";
    if (tasks.length === 1) {
      const first = tasks[0];
      return first ? `${first.ref} · ${first.summary}` : "1 task running";
    }
    return props.excludeTicketID
      ? `+${tasks.length} other tasks running`
      : `${tasks.length} tasks running`;
  };

  return (
    <Show when={runningTasks().length > 0}>
      <div
        ref={(el) => {
          containerRef = el;
        }}
        class={`running-tasks-footer${props.variant === "home" ? " is-home" : ""}`}
        data-open={expanded() ? "true" : "false"}
      >
        <Show when={expanded()}>
          <section class="running-tasks-popover" aria-label="Running background tasks">
            <For each={runningTasks()} keyed={(task) => task.id}>
              {(task) => (
                <button
                  type="button"
                  class="running-tasks-row"
                  onClick={() => {
                    setExpanded(false);
                    props.onOpenThread(task().ticketId);
                  }}
                >
                  <span class="chat-thread-dot is-running" aria-hidden="true" />
                  <span class="running-tasks-ref">{task().ref}</span>
                  <span class="running-tasks-title">{task().title}</span>
                  <span class="running-tasks-status">{task().summary}</span>
                </button>
              )}
            </For>
          </section>
        </Show>

        <button
          type="button"
          class="running-tasks-trigger"
          aria-expanded={expanded() ? "true" : "false"}
          onClick={() => {
            const tasks = runningTasks();
            if (tasks.length === 1 && tasks[0] && !expanded()) {
              props.onOpenThread(tasks[0].ticketId);
              return;
            }
            setExpanded((open) => !open);
          }}
        >
          <span class="chat-thread-dot is-running" aria-hidden="true" />
          <span class="running-tasks-label">{label()}</span>
          <Show when={runningTasks().length > 1}>
            <span class="running-tasks-chevron" aria-hidden="true">
              <Icon name="chevron" />
            </span>
          </Show>
        </button>
      </div>
    </Show>
  );
}
