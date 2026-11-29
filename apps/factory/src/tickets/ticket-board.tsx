import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { boardGroups } from "#interface-domain/board-groups";
import { type BoardStage, boardStages } from "#interface-domain/ticket-board";
import type { PrerequisiteView } from "#ticket-domain/dependency";
import { epicFamilyIds } from "#ticket-domain/epic";
import type { Ticket } from "../change/contracts";
import { Icon } from "../icon";
import type { InboxItem } from "../inbox/contracts";
import type { Epic } from "../projects/contracts";
import { type EpicEdit, EpicEditor } from "./epic-controls";

function needsYouCta(item: InboxItem): string {
  if (item.target === "review") return "Review →";
  if (item.target === "coding") return "Check build →";
  return "Reply →";
}

export function TicketBoardContents(props: {
  tickets: readonly Ticket[];
  epics: readonly Epic[];
  archivedTickets: readonly Ticket[];
  historyOpen: boolean;
  pending: boolean;
  selectedTicketID: string | undefined;
  stage: (ticket: Ticket) => BoardStage | "history";
  status: (ticket: Ticket) => string;
  blockers: (ticketID: string) => readonly PrerequisiteView[];
  reference: (ticketID: string) => string;
  onSelect(ticketID: string): void;
  onCreateTicket?(): void;
  needsYouItems?: readonly InboxItem[];
  onOpenInboxItem?(item: InboxItem, beside?: boolean): void;
  onCardContextMenu?(event: MouseEvent, ticket: Ticket): void;
  onCardDragStart?(event: DragEvent, ticket: Ticket): void;
  epicID: string;
  onEpic(id: string): void;
  onSaveEpic(input: EpicEdit, current?: Epic): Promise<boolean>;
  canCreateEpic?: boolean;
  ticketsIncomplete?: boolean;
  loadingMore?: boolean;
  onLoadMore?(): void;
}) {
  const [editing, setEditing] = createSignal(false);
  const [editingTitle, setEditingTitle] = createSignal(false);
  const [titleDraft, setTitleDraft] = createSignal("");
  const [creatingEpic, setCreatingEpic] = createSignal(false);
  const [draggingTicketID, setDraggingTicketID] = createSignal<string | undefined>(undefined);
  const [hoveredLane, setHoveredLane] = createSignal<BoardStage | undefined>(undefined);
  const selected = () => props.epics.find((epic) => epic.id === props.epicID);
  const family = () => epicFamilyIds(props.epics, props.epicID);
  const members = () =>
    props.tickets.filter((ticket) => ticket.epicId && family().has(ticket.epicId));
  const needsYouByTicketID = createMemo(() => {
    const map = new Map<string, InboxItem>();
    for (const item of props.needsYouItems ?? []) {
      if (!item.ticketId) continue;
      const existing = map.get(item.ticketId);
      // Prioritize review CTA for review items so cards in REVIEW show "Review →".
      if (!existing || (existing.target !== "review" && item.target === "review")) {
        map.set(item.ticketId, item);
      }
    }
    return map;
  });
  let board: HTMLDivElement | undefined;
  let dialog: HTMLDialogElement | undefined;
  let titleInput: HTMLInputElement | undefined;
  let savingTitle = false;
  let cancellingTitle = false;
  let opener: HTMLElement | undefined;
  let openerEpicID = "";
  let newEpicOpener: HTMLElement | undefined;
  const close = () => props.onEpic("");
  const startTitleEdit = (current: Epic) => {
    if (props.pending) return;
    cancellingTitle = false;
    savingTitle = false;
    setTitleDraft(current.title);
    setEditingTitle(true);
    queueMicrotask(() => {
      titleInput?.focus({ preventScroll: true });
      titleInput?.select();
    });
  };
  const cancelTitleEdit = () => {
    cancellingTitle = true;
    setEditingTitle(false);
  };
  const commitTitleEdit = async (current: Epic) => {
    if (cancellingTitle || savingTitle || !editingTitle()) return;
    const nextTitle = titleDraft().trim();
    setEditingTitle(false);
    if (!nextTitle || nextTitle === current.title) return;
    savingTitle = true;
    try {
      await props.onSaveEpic(
        {
          title: nextTitle,
          description: current.description,
          parentId: current.parentId,
        },
        current,
      );
    } finally {
      savingTitle = false;
    }
  };
  const open = (id: string, element: HTMLElement) => {
    if (!selected()) {
      opener = element;
      openerEpicID = id;
    }
    props.onEpic(id);
  };
  createEffect(
    () => selected()?.id,
    (id) => {
      setEditing(false);
      setEditingTitle(false);
      if (id) {
        openerEpicID ||= id;
        opener ??=
          document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
        if (dialog && !dialog.open) dialog.showModal();
        queueMicrotask(() => {
          if (selected()?.id !== id || !dialog?.open) return;
          dialog.scrollTop = 0;
          (
            dialog.querySelector<HTMLElement>(".epic-folder-content button") ??
            dialog.querySelector<HTMLElement>(".epic-folder-actions button:last-child")
          )?.focus({ preventScroll: true });
        });
      } else {
        dialog?.close();
        const target = opener?.isConnected
          ? opener
          : board?.querySelector<HTMLButtonElement>(`[data-epic-id="${CSS.escape(openerEpicID)}"]`);
        target?.focus({ preventScroll: true });
        opener = undefined;
        openerEpicID = "";
      }
    },
  );
  // Linear keyboard triage: J/K step cleanly across visible board cards, Enter opens the focused card.
  createEffect(
    () => props.historyOpen,
    (historyOpen) => {
      if (historyOpen || typeof window === "undefined") return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.key !== "j" && event.key !== "k" && event.key !== "Escape") return;
        if (!board?.isConnected || board.offsetParent === null) return;
        if (document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) return;
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        const cards = [
          ...board.querySelectorAll<HTMLButtonElement>(".ticket-card-body:not(:disabled)"),
        ];
        if (cards.length === 0) return;
        const active = document.activeElement as HTMLButtonElement | null;
        const index = active ? cards.indexOf(active) : -1;
        if (event.key === "Escape") {
          if (index >= 0) {
            event.preventDefault();
            active?.blur();
          }
          return;
        }
        event.preventDefault();
        const nextIndex =
          event.key === "j"
            ? index < 0
              ? 0
              : (index + 1) % cards.length
            : index < 0
              ? cards.length - 1
              : (index - 1 + cards.length) % cards.length;
        const nextCard = cards[nextIndex];
        nextCard?.focus({ preventScroll: false });
        nextCard?.scrollIntoView({ block: "nearest", inline: "nearest" });
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
  );
  const Card = (input: { ticket: Ticket; showStatus?: boolean }) => {
    const attentionItem = () => needsYouByTicketID().get(input.ticket.id);
    const openCard = () => {
      close();
      props.onSelect(input.ticket.id);
    };
    return (
      <article
        class={props.selectedTicketID === input.ticket.id ? "ticket-card selected" : "ticket-card"}
        data-ticket-id={input.ticket.id}
        data-needs-you={attentionItem() ? "true" : undefined}
        data-dragging={draggingTicketID() === input.ticket.id ? "true" : undefined}
        draggable={props.onCardDragStart ? "true" : "false"}
        onDragStart={(event) => {
          setDraggingTicketID(input.ticket.id);
          props.onCardDragStart?.(event, input.ticket);
        }}
        onDragEnd={() => {
          setDraggingTicketID(undefined);
          setHoveredLane(undefined);
        }}
        onContextMenu={(event) => props.onCardContextMenu?.(event, input.ticket)}
      >
        <button type="button" class="ticket-card-body" disabled={props.pending} onClick={openCard}>
          <div class="ticket-card-meta">
            <small>{props.reference(input.ticket.id)}</small>
            <Show when={attentionItem()}>
              {(item) => (
                <span class="ticket-needs-you-badge">
                  <span class="ticket-needs-you-dot" aria-hidden="true" />
                  <span class="ticket-needs-you-label">{needsYouCta(item())}</span>
                </span>
              )}
            </Show>
          </div>
          <strong>{input.ticket.title}</strong>
          <Show
            when={
              input.showStatus ||
              !["Idea", "Requirements", "Implementation"].includes(props.status(input.ticket))
            }
          >
            <span>{props.status(input.ticket)}</span>
          </Show>
        </button>
        <Show when={props.blockers(input.ticket.id).length}>
          <div class="ticket-card-blockers">
            <small>Blocked by</small>
            <For each={props.blockers(input.ticket.id)}>
              {(prerequisite) => (
                <button
                  type="button"
                  class="dependency-link"
                  disabled={props.pending}
                  onClick={() => {
                    close();
                    props.onSelect(prerequisite.id);
                  }}
                >
                  {prerequisite.title}
                </button>
              )}
            </For>
          </div>
        </Show>
      </article>
    );
  };
  const Folder = (input: { epic: { id: string; title: string }; tickets: readonly Ticket[] }) => (
    <article class="epic-stack">
      <button
        type="button"
        class="epic-stack-open"
        data-epic-id={input.epic.id}
        aria-label={`Open Epic ${input.epic.title}${input.tickets[0] ? ` ${input.tickets[0].title}` : ""} ${input.tickets.length}${props.ticketsIncomplete ? " loaded" : ""}`}
        aria-haspopup="dialog"
        onClick={(event) => open(input.epic.id, event.currentTarget)}
      >
        <Icon name="folder" />
        <span class="epic-stack-label">
          <strong>{input.epic.title}</strong>{" "}
          <Show when={input.tickets[0]}>
            <span class="epic-stack-preview">{input.tickets[0]?.title}</span>
          </Show>
        </span>{" "}
        <small>
          {input.tickets.length}
          {props.ticketsIncomplete ? " loaded" : ""}
        </small>
      </button>
    </article>
  );
  const emptyRoots = () =>
    props.epics.filter((epic) => {
      if (epic.parentId && props.epics.some((parent) => parent.id === epic.parentId)) return false;
      const ids = epicFamilyIds(props.epics, epic.id);
      return !props.tickets.some((ticket) => ticket.epicId && ids.has(ticket.epicId));
    });
  return (
    <>
      <Show
        when={!props.historyOpen}
        fallback={
          <div class="board board-history board-enter">
            <section class="ticket-archive" aria-label="history">
              <header class="ticket-archive-heading">
                <span>Completed &amp; cancelled</span>
                <span>{props.archivedTickets.length} tickets</span>
              </header>
              <For each={props.archivedTickets} keyed={(ticket) => ticket.id}>
                {(ticket) => (
                  <button
                    type="button"
                    class="ticket-archive-row"
                    disabled={props.pending}
                    onClick={() => props.onSelect(ticket().id)}
                  >
                    <small class="ticket-archive-reference">{props.reference(ticket().id)}</small>
                    <strong class="ticket-archive-title">{ticket().title}</strong>
                    <span class="ticket-archive-status">{props.status(ticket())}</span>
                  </button>
                )}
              </For>
            </section>
          </div>
        }
      >
        <div
          ref={board}
          class="board board-enter"
          data-drag-active={draggingTicketID() ? "true" : undefined}
          // An empty board still scrolls sideways on a phone, so keyboard users must reach it.
          {...(props.tickets.length || props.epics.length
            ? {}
            : { tabindex: 0, role: "group" as const, "aria-label": "Ticket stages" })}
          style={{ "--board-stage-count": boardStages.length }}
        >
          <For each={boardStages}>
            {(stage) => {
              const tickets = () => {
                const attention = needsYouByTicketID();
                const stageTickets = props.tickets.filter(
                  (ticket) => props.stage(ticket) === stage.id,
                );
                if (attention.size === 0) return stageTickets;
                return [...stageTickets].sort(
                  (a, b) => Number(attention.has(b.id)) - Number(attention.has(a.id)),
                );
              };
              return (
                <section
                  class="lane"
                  aria-label={stage.id}
                  aria-describedby={`lane-count-${stage.id}`}
                  data-drop-hover={
                    draggingTicketID() && hoveredLane() === stage.id ? "true" : undefined
                  }
                  onDragEnter={() => {
                    if (draggingTicketID()) setHoveredLane(stage.id);
                  }}
                  onDragOver={() => {
                    if (draggingTicketID() && hoveredLane() !== stage.id) setHoveredLane(stage.id);
                  }}
                  onDragLeave={(event) => {
                    if (
                      event.relatedTarget instanceof Node &&
                      event.currentTarget.contains(event.relatedTarget)
                    ) {
                      return;
                    }
                    if (hoveredLane() === stage.id) setHoveredLane(undefined);
                  }}
                  onDrop={() => {
                    setHoveredLane(undefined);
                    setDraggingTicketID(undefined);
                  }}
                >
                  <header class="lane-heading">
                    <h2>{stage.label}</h2>
                    <Show when={tickets().length > 0}>
                      <span class="lane-count" aria-hidden="true">
                        {tickets().length}
                      </span>
                    </Show>
                    <Show when={stage.id === "ideas" && props.onCreateTicket}>
                      <button
                        type="button"
                        class="lane-add-ticket"
                        aria-label="New ticket"
                        data-tip="New ticket"
                        data-tip-kbd="N"
                        data-tip-speed="quick"
                        disabled={props.pending}
                        onClick={() => props.onCreateTicket?.()}
                      >
                        <Icon name="plus" />
                      </button>
                    </Show>
                  </header>
                  <span class="sr-only" id={`lane-count-${stage.id}`}>
                    {tickets().length} {tickets().length === 1 ? "ticket" : "tickets"}
                  </span>
                  <div class="lane-tickets">
                    <For
                      each={boardGroups(tickets(), props.epics)}
                      keyed={(group) =>
                        group.kind === "epic"
                          ? `epic:${group.epic.id}`
                          : `ticket:${group.ticket.id}`
                      }
                    >
                      {(group) => {
                        const epic = () => {
                          const value = group();
                          return value.kind === "epic" ? value : undefined;
                        };
                        const ticket = () => {
                          const value = group();
                          return value.kind === "ticket" ? value.ticket : undefined;
                        };
                        return (
                          <Show
                            when={epic()}
                            fallback={
                              <Show when={ticket()}>{(value) => <Card ticket={value()} />}</Show>
                            }
                          >
                            {(value) => <Folder epic={value().epic} tickets={value().tickets} />}
                          </Show>
                        );
                      }}
                    </For>
                    <Show when={stage.id === "ideas"}>
                      <For each={emptyRoots()} keyed={(epic) => epic.id}>
                        {(epic) => <Folder epic={epic()} tickets={[]} />}
                      </For>
                    </Show>
                    <Show
                      when={
                        stage.id === "ideas" &&
                        !props.tickets.length &&
                        !props.epics.length &&
                        !props.ticketsIncomplete
                      }
                    >
                      <p class="lane-empty" role="status">
                        No Tickets yet. Choose New ticket to write the first one.
                      </p>
                    </Show>
                    <Show when={stage.id === "ideas" && props.canCreateEpic !== false}>
                      <button
                        type="button"
                        class="workspace-action board-new-epic"
                        disabled={props.pending}
                        onClick={(event) => {
                          newEpicOpener = event.currentTarget;
                          setCreatingEpic(true);
                        }}
                      >
                        <Icon name="plus" />
                        <span>New Epic</span>
                      </button>
                    </Show>
                  </div>
                </section>
              );
            }}
          </For>
        </div>
      </Show>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Native Escape/onCancel and the Close button handle keyboard dismissal; this click handles only the backdrop. */}
      <dialog
        ref={dialog}
        class="epic-folder"
        aria-labelledby="epic-folder-title"
        onCancel={(event) => {
          event.preventDefault();
          if (editingTitle()) {
            cancelTitleEdit();
            return;
          }
          close();
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            close();
        }}
      >
        <Show when={selected()}>
          {(epic) => (
            <>
              <header class="epic-folder-heading">
                <Show when={props.epics.find((parent) => parent.id === epic().parentId)}>
                  {(parent) => (
                    <div class="epic-folder-parent">
                      <button
                        type="button"
                        class="epic-folder-breadcrumb"
                        onClick={() => props.onEpic(parent().id)}
                      >
                        <span aria-hidden="true">↑</span>
                        <span>{parent().title}</span>
                      </button>
                    </div>
                  )}
                </Show>
                <div class="epic-folder-title-row">
                  <div class="epic-folder-title">
                    <Show
                      when={editingTitle()}
                      fallback={
                        <h2 id="epic-folder-title">
                          <button
                            type="button"
                            class="epic-folder-title-button"
                            title="Click to rename Epic"
                            disabled={props.pending}
                            onClick={() => startTitleEdit(epic())}
                          >
                            {epic().title}
                          </button>
                        </h2>
                      }
                    >
                      <h2 id="epic-folder-title" class="epic-folder-title-editing">
                        <span class="sr-only">{epic().title}</span>
                        <input
                          ref={titleInput}
                          type="text"
                          class="epic-folder-title-input"
                          aria-label="Epic title"
                          value={titleDraft()}
                          onInput={(event) => setTitleDraft(event.currentTarget.value)}
                          onBlur={() => void commitTitleEdit(epic())}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.isComposing) {
                              event.preventDefault();
                              void commitTitleEdit(epic());
                              return;
                            }
                            if (event.key === "Escape") {
                              event.preventDefault();
                              event.stopPropagation();
                              cancelTitleEdit();
                            }
                          }}
                        />
                      </h2>
                    </Show>
                    <span class="epic-progress">
                      {members().filter((ticket) => ticket.state === "done").length}/
                      {members().length} done{props.ticketsIncomplete ? " in loaded pages" : ""}
                      <Show when={members().some((ticket) => ticket.state === "cancelled")}>
                        {" · "}
                        {members().filter((ticket) => ticket.state === "cancelled").length}{" "}
                        cancelled
                      </Show>
                    </span>
                  </div>
                  <div class="epic-folder-actions">
                    <Show when={props.ticketsIncomplete && props.onLoadMore}>
                      <button
                        type="button"
                        class="workspace-action"
                        disabled={props.pending || props.loadingMore}
                        onClick={() => props.onLoadMore?.()}
                      >
                        {props.loadingMore ? "Loading Tickets…" : "Show more Tickets"}
                      </button>
                    </Show>
                    <button
                      type="button"
                      class="workspace-action epic-folder-edit"
                      aria-label="Edit Epic"
                      disabled={props.pending}
                      onClick={() => setEditing(true)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="bare-icon epic-folder-close"
                      aria-label="Close Epic"
                      title="Close Epic"
                      onClick={close}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                </div>
              </header>
              <Show when={epic().description}>
                <p class="epic-folder-description">{epic().description}</p>
              </Show>
              <div class="epic-folder-content epic-folder-grid">
                <For
                  each={props.epics.filter((child) => child.parentId === epic().id)}
                  keyed={(child) => child.id}
                >
                  {(child) => (
                    <Folder
                      epic={child()}
                      tickets={members().filter(
                        (ticket) =>
                          ticket.epicId &&
                          epicFamilyIds(props.epics, child().id).has(ticket.epicId),
                      )}
                    />
                  )}
                </For>
                <For
                  each={[...boardStages.map((stage) => stage.id), "history"].flatMap((stage) =>
                    members().filter(
                      (ticket) => ticket.epicId === epic().id && props.stage(ticket) === stage,
                    ),
                  )}
                  keyed={(ticket) => ticket.id}
                >
                  {(ticket) => <Card ticket={ticket()} showStatus />}
                </For>
                <Show
                  when={
                    !members().length && !props.epics.some((child) => child.parentId === epic().id)
                  }
                >
                  <p class="epic-folder-empty">
                    {props.ticketsIncomplete
                      ? "No Tickets in the loaded pages. Show more to find other work in this Epic."
                      : "No tickets in this Epic yet."}
                  </p>
                </Show>
              </div>
            </>
          )}
        </Show>
      </dialog>
      <Show when={creatingEpic() || (editing() && selected())}>
        <EpicEditor
          current={creatingEpic() ? undefined : selected()}
          epics={props.epics}
          pending={props.pending}
          onClose={() => {
            if (creatingEpic()) {
              setCreatingEpic(false);
              const target = newEpicOpener;
              newEpicOpener = undefined;
              queueMicrotask(() => target?.focus({ preventScroll: true }));
            } else {
              setEditing(false);
            }
          }}
          onSave={async (input) => {
            const current = creatingEpic() ? undefined : selected();
            if (await props.onSaveEpic(input, current)) {
              setCreatingEpic(false);
              setEditing(false);
              newEpicOpener = undefined;
            }
          }}
        />
      </Show>
    </>
  );
}
