import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { ticketBoardStatus } from "#interface-domain/ticket-board";
import type { Ticket } from "../change/contracts";
import { Icon } from "../icon";
import type { InboxItem } from "../inbox/contracts";
import type { ConversationView } from "../project-agent/contracts";
import { ticketReference } from "../projects/ticket-content";
import type { AssistantPanelModel } from "./assistant-panel-model";
import { writeDockDragPayload } from "./top-dock";
import "./orchestrator-objects.css";

export type OrchestratorTicketStage =
  | "review"
  | "building"
  | "spec"
  | "ideas"
  | "done"
  | "cancelled";

export interface OrchestratorTicketStageInfo {
  readonly stage: OrchestratorTicketStage;
  readonly label: string;
  readonly status: string;
}

export interface OrchestratorPulseGroup {
  readonly stage: "review" | "building" | "spec" | "ideas";
  readonly label: string;
  readonly count: number;
  readonly tickets: readonly Ticket[];
}

export interface ProjectPulseSummary {
  readonly groups: readonly OrchestratorPulseGroup[];
  readonly activeCount: number;
  readonly totalCount: number;
  readonly doneCount: number;
  readonly pulseLine: string;
  readonly spotlightTickets: readonly Ticket[];
  readonly reviewTicketID: string | undefined;
}

const TICKET_REF_PATTERN = /\bTCK-([A-Z0-9]{4,10})\b/gi;
const MENTION_TRIGGER_PATTERN = /(?:^|[\s([{"'])@([^\s@]{0,40})$/;

const ORCHESTRATOR_STARTERS = [
  {
    label: "Plan a new feature",
    prompt: "Let's plan a new feature: ",
  },
  {
    label: "Explain how something works",
    prompt: "Explain how ",
  },
  {
    label: "Fix a bug or UI tweak",
    prompt: "I'd like to fix an issue where ",
  },
  {
    label: "Prioritize our Ideas",
    prompt: "Help me prioritize our current Ideas and decide what to tackle next.",
  },
] as const;

export function isActiveTicket(ticket: Ticket): boolean {
  return (
    !ticket.trashedAt &&
    !ticket.convertedToEpicId &&
    ticket.state !== "done" &&
    ticket.state !== "cancelled"
  );
}

export function resolveOrchestratorTicketStage(
  ticket: Ticket,
  reviewTicketID?: string,
): OrchestratorTicketStageInfo {
  if (ticket.state === "done") {
    return { stage: "done", label: "Delivered", status: "Delivered" };
  }
  if (ticket.state === "cancelled") {
    return { stage: "cancelled", label: "Cancelled", status: "Cancelled" };
  }
  if (reviewTicketID && ticket.id === reviewTicketID) {
    return { stage: "review", label: "Review", status: "Ready for review" };
  }
  if (ticket.state === "in-progress") {
    return { stage: "building", label: "Building", status: "Building" };
  }
  if (ticket.state === "ready") {
    return { stage: "spec", label: "Spec", status: "Ready for build" };
  }
  return {
    stage: "ideas",
    label: "Ideas",
    status: ticketBoardStatus({ ticketState: ticket.state }),
  };
}

export function extractReferencedTickets(
  entry: ConversationView["entries"][number],
  tickets: readonly Ticket[],
  excludeTicketID?: string,
): Ticket[] {
  if (entry.actor === "user" || tickets.length === 0) return [];
  const byID = new Map<string, Ticket>();
  const byRef = new Map<string, Ticket>();
  const normalizedTickets: Array<{ normalizedID: string; ticket: Ticket }> = [];

  for (const ticket of tickets) {
    if (ticket.trashedAt) continue;
    byID.set(ticket.id, ticket);
    byRef.set(ticketReference(ticket.id).toUpperCase(), ticket);
    normalizedTickets.push({
      normalizedID: ticket.id.replaceAll("-", "").toUpperCase(),
      ticket,
    });
  }

  const found: Ticket[] = [];
  const seen = new Set<string>();
  const push = (ticket: Ticket | undefined) => {
    if (!ticket || seen.has(ticket.id)) return;
    if (excludeTicketID && ticket.id === excludeTicketID) return;
    seen.add(ticket.id);
    found.push(ticket);
  };

  for (const citation of entry.citations) {
    if (citation.source === "ticket") {
      push(byID.get(citation.id));
    }
  }

  for (const match of entry.body.matchAll(TICKET_REF_PATTERN)) {
    const full = match[0].toUpperCase();
    const exact = byRef.get(full);
    if (exact) {
      push(exact);
      continue;
    }
    const code = match[1]?.toUpperCase();
    if (!code) continue;
    const prefixMatches = normalizedTickets.filter((item) => item.normalizedID.startsWith(code));
    if (prefixMatches.length === 1) {
      push(prefixMatches[0]?.ticket);
    }
  }

  return found;
}

export function formatTicketMention(ticket: Ticket): string {
  return `\`${ticketReference(ticket.id)}\` (${ticket.title})`;
}

export function ticketMentionQuery(text: string, start: number, end = start): string | null {
  if (start !== end) return null;
  const match = MENTION_TRIGGER_PATTERN.exec(text.slice(0, start));
  return match ? (match[1] ?? "") : null;
}

export function insertTicketMention(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  ticket: Ticket,
): { text: string; cursor: number } {
  const start = Math.max(0, Math.min(text.length, selectionStart));
  const end = Math.max(start, Math.min(text.length, selectionEnd));
  const before = text.slice(0, start);
  const match = MENTION_TRIGGER_PATTERN.exec(before);
  let replaceFrom = start;
  if (match) {
    const tokenLength = (match[1]?.length ?? 0) + 1;
    replaceFrom = Math.max(0, start - tokenLength);
  }
  const mention = formatTicketMention(ticket);
  const after = text.slice(end);
  const needsTrailingSpace = after.length === 0 || !/^\s/.test(after);
  const inserted = `${mention}${needsTrailingSpace ? " " : ""}`;
  return {
    text: text.slice(0, replaceFrom) + inserted + after,
    cursor: replaceFrom + inserted.length,
  };
}

export function insertTicketIntoComposer(textarea: HTMLTextAreaElement, ticket: Ticket): void {
  if (textarea.disabled) return;
  const focused = document.activeElement === textarea;
  const start = focused ? textarea.selectionStart : textarea.value.length;
  const end = focused ? textarea.selectionEnd : textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
  const needsTrailingSpace = after.length === 0 || !/^\s/.test(after);
  const inserted = `${needsLeadingSpace ? " " : ""}${formatTicketMention(ticket)}${needsTrailingSpace ? " " : ""}`;
  textarea.value = before + inserted + after;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.focus({ preventScroll: true });
  const cursor = start + inserted.length;
  textarea.setSelectionRange(cursor, cursor);
}

export function prefillOrchestratorComposer(panel: HTMLElement | undefined, text: string): void {
  const textarea = panel?.querySelector<HTMLTextAreaElement>("form.agent-composer textarea");
  if (!textarea || textarea.disabled) return;
  textarea.value = text;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(text.length, text.length);
}

export function insertTicketIntoPanelComposer(
  panel: HTMLElement | undefined,
  ticket: Ticket,
): void {
  const textarea = panel?.querySelector<HTMLTextAreaElement>("form.agent-composer textarea");
  if (!textarea) return;
  insertTicketIntoComposer(textarea, ticket);
}

export function summarizeProjectPulse(
  tickets: readonly Ticket[],
  nextInboxItem?: InboxItem,
): ProjectPulseSummary {
  const visible = tickets.filter((ticket) => !ticket.trashedAt && !ticket.convertedToEpicId);
  const reviewTicketID =
    nextInboxItem && nextInboxItem.target === "review" && nextInboxItem.ticketId
      ? nextInboxItem.ticketId
      : undefined;

  const review: Ticket[] = [];
  const building: Ticket[] = [];
  const spec: Ticket[] = [];
  const ideas: Ticket[] = [];
  let doneCount = 0;

  for (const ticket of visible) {
    if (ticket.state === "done") {
      doneCount += 1;
      continue;
    }
    if (ticket.state === "cancelled") continue;
    const { stage } = resolveOrchestratorTicketStage(ticket, reviewTicketID);
    if (stage === "review") review.push(ticket);
    else if (stage === "building") building.push(ticket);
    else if (stage === "spec") spec.push(ticket);
    else ideas.push(ticket);
  }

  const allGroups: OrchestratorPulseGroup[] = [
    { stage: "review", label: "Review", count: review.length, tickets: review },
    { stage: "building", label: "Building", count: building.length, tickets: building },
    { stage: "spec", label: "Spec", count: spec.length, tickets: spec },
    { stage: "ideas", label: "Ideas", count: ideas.length, tickets: ideas },
  ];
  const groups = allGroups.filter((group) => group.count > 0);
  const activeCount = review.length + building.length + spec.length + ideas.length;

  const countFragments: string[] = [];
  if (review.length > 0) countFragments.push(`${review.length} in Review`);
  if (building.length > 0) countFragments.push(`${building.length} Building`);
  if (spec.length > 0) countFragments.push(`${spec.length} in Spec`);
  if (ideas.length > 0) {
    countFragments.push(`${ideas.length} ${ideas.length === 1 ? "Idea" : "Ideas"}`);
  }

  const pulseLine =
    countFragments.length > 0
      ? countFragments.join(" · ")
      : doneCount > 0
        ? `${doneCount} ${doneCount === 1 ? "Ticket" : "Tickets"} delivered · ready for what's next`
        : "Ask about the Project, or describe a change you want to work on.";

  const spotlightTickets = [...review, ...building, ...spec, ...ideas].slice(0, 3);

  return {
    groups,
    activeCount,
    totalCount: visible.length,
    doneCount,
    pulseLine,
    spotlightTickets,
    reviewTicketID,
  };
}

export function OrchestratorTicketCard(props: {
  ticket: Ticket;
  reviewTicketID?: string | undefined;
  selected?: boolean | undefined;
  compact?: boolean | undefined;
  onOpen: (ticketID: string, splitHint?: boolean) => void;
  onOpenThread?: ((ticketID: string) => void) | undefined;
  onAsk?: ((ticket: Ticket) => void) | undefined;
}) {
  const stageInfo = () => resolveOrchestratorTicketStage(props.ticket, props.reviewTicketID);
  const refCode = () => ticketReference(props.ticket.id);

  return (
    <article
      class={`orchestrator-ticket-card${props.selected ? " is-selected" : ""}${props.compact ? " is-compact" : ""}`}
      data-stage={stageInfo().stage}
      draggable="true"
      onDragStart={(event) =>
        writeDockDragPayload(event, { kind: "ticket", ticketID: props.ticket.id })
      }
    >
      <button
        type="button"
        class="orchestrator-ticket-body"
        title={`${refCode()} · ${props.ticket.title} (drag to split or drop into chat)`}
        onClick={(event) => props.onOpen(props.ticket.id, event.altKey)}
      >
        <div class="orchestrator-ticket-meta">
          <span class="orchestrator-stage-dot" data-stage={stageInfo().stage} aria-hidden="true" />
          <span class="orchestrator-ticket-ref">{refCode()}</span>
          <span class="orchestrator-ticket-stage">{stageInfo().label}</span>
        </div>
        <strong class="orchestrator-ticket-title">{props.ticket.title}</strong>
      </button>

      <div class="orchestrator-ticket-actions">
        <Show when={props.onOpenThread}>
          {(onOpenThread) => (
            <button
              type="button"
              class="orchestrator-ticket-action"
              aria-label={`Open ${refCode()} thread`}
              title={`Open ${refCode()} thread`}
              onClick={(event) => {
                event.stopPropagation();
                onOpenThread()(props.ticket.id);
              }}
            >
              Thread
            </button>
          )}
        </Show>
        <Show when={props.onAsk}>
          {(onAsk) => (
            <button
              type="button"
              class="orchestrator-ticket-action"
              aria-label={`Ask about ${refCode()}`}
              onClick={(event) => {
                event.stopPropagation();
                onAsk()(props.ticket);
              }}
            >
              Ask
            </button>
          )}
        </Show>
        <button
          type="button"
          class="orchestrator-ticket-action orchestrator-ticket-open"
          aria-label={`Open ${refCode()}`}
          title={`Open ${refCode()} (drag card to split)`}
          onClick={(event) => {
            event.stopPropagation();
            props.onOpen(props.ticket.id, true);
          }}
        >
          <span>Open</span>
          <span aria-hidden="true">↗</span>
        </button>
      </div>
    </article>
  );
}

export function OrchestratorTicketCardRow(props: {
  tickets: readonly Ticket[];
  reviewTicketID?: string | undefined;
  selectedTicketID?: string | undefined;
  onOpen: (ticketID: string, splitHint?: boolean) => void;
  onOpenThread?: ((ticketID: string) => void) | undefined;
}) {
  return (
    <Show when={props.tickets.length > 0}>
      <section class="orchestrator-ticket-row" aria-label="Referenced Tickets">
        <For each={props.tickets} keyed={(ticket) => ticket.id}>
          {(ticket) => (
            <OrchestratorTicketCard
              ticket={ticket()}
              reviewTicketID={props.reviewTicketID}
              selected={props.selectedTicketID === ticket().id}
              compact
              onOpen={props.onOpen}
              onOpenThread={props.onOpenThread}
            />
          )}
        </For>
      </section>
    </Show>
  );
}

export function OrchestratorPulseWelcome(props: { model: AssistantPanelModel }) {
  const pulse = createMemo(() =>
    summarizeProjectPulse(props.model.ticketList(), props.model.nextInboxItem?.()),
  );

  return (
    <div class="orchestrator-welcome">
      <div class="orchestrator-welcome-header">
        <span class="orchestrator-welcome-emblem" aria-hidden="true">
          <Icon name="agent" />
        </span>
        <h2 class="orchestrator-welcome-title">
          {props.model.selectedProject()?.name ?? "Factory Assistant"}
        </h2>
        <p class="orchestrator-welcome-pulse">{pulse().pulseLine}</p>
      </div>

      <Show when={pulse().spotlightTickets.length > 0}>
        <section class="orchestrator-welcome-active" aria-label="Active Tickets">
          <div class="orchestrator-welcome-section-label">Active work</div>
          <div class="orchestrator-welcome-cards">
            <For each={pulse().spotlightTickets} keyed={(ticket) => ticket.id}>
              {(ticket) => (
                <OrchestratorTicketCard
                  ticket={ticket()}
                  reviewTicketID={pulse().reviewTicketID}
                  selected={props.model.selectedTicketID() === ticket().id}
                  compact
                  onOpen={(ticketID) => props.model.selectTicket(ticketID)}
                  onAsk={(target) =>
                    prefillOrchestratorComposer(
                      props.model.agentPanelElement,
                      `About ${ticketReference(target.id)} (${target.title}): `,
                    )
                  }
                />
              )}
            </For>
          </div>
        </section>
      </Show>

      <fieldset class="chat-starter-chips" aria-label="Starter prompts">
        <For each={ORCHESTRATOR_STARTERS}>
          {(starter) => (
            <button
              type="button"
              class="chat-starter-chip"
              onClick={() =>
                prefillOrchestratorComposer(props.model.agentPanelElement, starter.prompt)
              }
            >
              {starter.label}
            </button>
          )}
        </For>
      </fieldset>
    </div>
  );
}

export function OrchestratorPulseBar(props: { model: AssistantPanelModel }) {
  const pulse = createMemo(() =>
    summarizeProjectPulse(props.model.ticketList(), props.model.nextInboxItem?.()),
  );
  const [openStage, setOpenStage] = createSignal<OrchestratorPulseGroup["stage"] | null>(null);
  let barElement: HTMLElement | undefined;
  let lastTrigger: HTMLButtonElement | undefined;

  const activeGroup = createMemo(() => {
    const stage = openStage();
    if (!stage) return undefined;
    return pulse().groups.find((group) => group.stage === stage);
  });

  createEffect(openStage, (stage) => {
    if (!stage) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && barElement?.contains(event.target)) return;
      setOpenStage(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpenStage(null);
      lastTrigger?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  });

  createEffect(activeGroup, (group) => {
    if (!group && openStage() !== null) setOpenStage(null);
  });

  return (
    <Show when={props.model.ticketList().length > 0}>
      <section class="orchestrator-pulse-bar" ref={barElement} aria-label="Project pulse">
        <div class="orchestrator-pulse-pills">
          <Show
            when={pulse().groups.length > 0}
            fallback={
              <span class="orchestrator-pulse-quiet">
                {pulse().doneCount > 0
                  ? `${pulse().doneCount} delivered · all caught up`
                  : "All caught up"}
              </span>
            }
          >
            <For each={pulse().groups}>
              {(group) => {
                const expanded = () => openStage() === group.stage;
                return (
                  <button
                    type="button"
                    class="orchestrator-pulse-pill"
                    data-stage={group.stage}
                    data-open={expanded() ? "true" : "false"}
                    aria-expanded={expanded() ? "true" : "false"}
                    aria-haspopup="menu"
                    onClick={(event) => {
                      lastTrigger = event.currentTarget;
                      setOpenStage((current) => (current === group.stage ? null : group.stage));
                    }}
                  >
                    <span
                      class="orchestrator-stage-dot"
                      data-stage={group.stage}
                      aria-hidden="true"
                    />
                    <span>{group.label}</span>
                    <span class="orchestrator-pulse-count">{group.count}</span>
                  </button>
                );
              }}
            </For>
          </Show>
        </div>

        <Show when={activeGroup()}>
          {(group) => (
            <div
              class="orchestrator-pulse-popover"
              role="menu"
              aria-label={`${group().label} Tickets`}
            >
              <header class="orchestrator-pulse-popover-head">
                <span
                  class="orchestrator-stage-dot"
                  data-stage={group().stage}
                  aria-hidden="true"
                />
                <strong>{group().label}</strong>
                <span>{group().count}</span>
              </header>
              <ul class="orchestrator-pulse-popover-list">
                <For each={group().tickets.slice(0, 8)} keyed={(ticket) => ticket.id}>
                  {(ticket) => {
                    const refCode = () => ticketReference(ticket().id);
                    return (
                      <li class="orchestrator-pulse-popover-item">
                        <button
                          type="button"
                          role="menuitem"
                          class="orchestrator-pulse-item-open"
                          draggable="true"
                          onDragStart={(event) =>
                            writeDockDragPayload(event, { kind: "ticket", ticketID: ticket().id })
                          }
                          onClick={() => {
                            setOpenStage(null);
                            props.model.selectTicket(ticket().id);
                          }}
                        >
                          <span class="orchestrator-ticket-ref">{refCode()}</span>
                          <span class="orchestrator-pulse-item-title">{ticket().title}</span>
                        </button>
                        <button
                          type="button"
                          class="orchestrator-pulse-item-mention"
                          aria-label={`Mention ${refCode()} in chat`}
                          title={`Insert ${refCode()} into message`}
                          onClick={() => {
                            setOpenStage(null);
                            insertTicketIntoPanelComposer(props.model.agentPanelElement, ticket());
                          }}
                        >
                          @
                        </button>
                      </li>
                    );
                  }}
                </For>
              </ul>
            </div>
          )}
        </Show>
      </section>
    </Show>
  );
}

const STAGE_RANK: Record<OrchestratorTicketStage, number> = {
  review: 0,
  building: 1,
  spec: 2,
  ideas: 3,
  done: 4,
  cancelled: 5,
};

export function ChatObjectPicker(props: {
  tickets: readonly Ticket[];
  reviewTicketID?: string | undefined;
  disabled?: boolean | undefined;
}) {
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [active, setActive] = createSignal(0);
  const [position, setPosition] = createSignal<Record<string, string>>({});
  let textarea: HTMLTextAreaElement | undefined;
  let popup: HTMLDivElement | undefined;
  let disposed = false;
  let focusFrame = 0;
  const id = `chat-objects-${crypto.randomUUID()}`;

  const matches = createMemo(() => {
    const normalizedQuery = query().trim().toLocaleLowerCase();
    const candidates = props.tickets.filter((ticket) => !ticket.trashedAt);
    const scored: Array<{ ticket: Ticket; score: number }> = [];

    for (const ticket of candidates) {
      const refCode = ticketReference(ticket.id).toLocaleLowerCase();
      const title = ticket.title.toLocaleLowerCase();
      const stageInfo = resolveOrchestratorTicketStage(ticket, props.reviewTicketID);
      const stageLabel = stageInfo.label.toLocaleLowerCase();

      if (!normalizedQuery) {
        scored.push({ ticket, score: STAGE_RANK[stageInfo.stage] });
        continue;
      }

      if (refCode.startsWith(normalizedQuery) || refCode.slice(4).startsWith(normalizedQuery)) {
        scored.push({ ticket, score: -20 + STAGE_RANK[stageInfo.stage] });
      } else if (title.startsWith(normalizedQuery)) {
        scored.push({ ticket, score: -10 + STAGE_RANK[stageInfo.stage] });
      } else if (
        refCode.includes(normalizedQuery) ||
        title.includes(normalizedQuery) ||
        stageLabel.includes(normalizedQuery)
      ) {
        scored.push({ ticket, score: STAGE_RANK[stageInfo.stage] });
      }
    }

    scored.sort((left, right) => left.score - right.score);
    return scored.slice(0, 12).map((entry) => entry.ticket);
  });

  const place = () => {
    const rectangle = textarea?.getBoundingClientRect();
    if (!rectangle) return;
    const width = Math.min(380, Math.max(240, rectangle.width), innerWidth - 16);
    setPosition({
      left: `${Math.max(8, Math.min(rectangle.left, innerWidth - width - 8))}px`,
      bottom: `${Math.max(8, innerHeight - rectangle.top + 8)}px`,
      width: `${width}px`,
      "max-height": `min(18rem, ${Math.max(96, rectangle.top - 16)}px)`,
    });
  };

  createEffect(open, (visible) => {
    if (!visible) return;
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  });

  createEffect(
    () => [open(), active(), matches().map((ticket) => ticket.id)] as const,
    ([visible, index, ids]) => {
      if (!textarea) return;
      const ticketID = ids[index];
      if (visible && ticketID) textarea.setAttribute("aria-activedescendant", `${id}-${ticketID}`);
      else if (textarea.getAttribute("aria-activedescendant")?.startsWith(`${id}-`)) {
        textarea.removeAttribute("aria-activedescendant");
      }
    },
  );

  const hide = () => {
    if (popup?.matches(":popover-open")) popup.hidePopover();
  };

  createEffect(
    () => matches().length,
    (count) => {
      if (active() >= count) setActive(0);
    },
  );

  createEffect(
    () => Boolean(props.disabled),
    (disabled) => {
      if (disabled) hide();
    },
  );

  const sync = () => {
    if (!textarea || textarea.disabled || props.disabled) {
      hide();
      return;
    }
    const next = ticketMentionQuery(textarea.value, textarea.selectionStart, textarea.selectionEnd);
    if (next === null) {
      hide();
      return;
    }
    if (next !== query()) {
      setQuery(next);
      setActive(0);
    }
    place();
    if (!popup?.matches(":popover-open")) {
      popup?.showPopover();
    }
  };

  const keyup = (event: KeyboardEvent) => {
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      sync();
    }
  };

  const choose = (ticket: Ticket) => {
    if (!textarea || textarea.disabled) return;
    const inserted = insertTicketMention(
      textarea.value,
      textarea.selectionStart,
      textarea.selectionEnd,
      ticket,
    );
    textarea.value = inserted.text;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    hide();
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(inserted.cursor, inserted.cursor);
  };

  const keydown = (event: KeyboardEvent) => {
    if (!open() || event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      hide();
      return;
    }
    const options = matches();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!options.length) return;
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActive((value) => (value + direction + options.length) % options.length);
      queueMicrotask(() =>
        popup?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }),
      );
    } else if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
      if (!options.length) {
        hide();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const selected = options[active()];
      if (selected) choose(selected);
    }
  };

  const blur = () => {
    cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(() => {
      if (
        !disposed &&
        document.activeElement !== textarea &&
        !popup?.contains(document.activeElement)
      ) {
        hide();
      }
    });
  };

  onCleanup(() => {
    disposed = true;
    cancelAnimationFrame(focusFrame);
    textarea?.removeEventListener("input", sync);
    textarea?.removeEventListener("click", sync);
    textarea?.removeEventListener("select", sync);
    textarea?.removeEventListener("keyup", keyup);
    textarea?.removeEventListener("blur", blur);
    textarea?.removeEventListener("keydown", keydown, true);
    if (textarea?.getAttribute("aria-activedescendant")?.startsWith(`${id}-`)) {
      textarea.removeAttribute("aria-activedescendant");
    }
  });

  return (
    <span
      class="chat-object-invoker"
      ref={(element) =>
        queueMicrotask(() => {
          if (disposed) return;
          textarea = element.closest("form")?.querySelector("textarea") ?? undefined;
          if (!textarea) return;
          textarea.addEventListener("input", sync);
          textarea.addEventListener("click", sync);
          textarea.addEventListener("select", sync);
          textarea.addEventListener("keyup", keyup);
          textarea.addEventListener("blur", blur);
          textarea.addEventListener("keydown", keydown, true);
        })
      }
    >
      <div
        ref={popup}
        id={id}
        class="chat-object-picker"
        role="listbox"
        aria-label="Mention a Ticket"
        popover="auto"
        style={position()}
        onToggle={(event) => {
          const visible = event.newState === "open";
          setOpen(visible);
          if (visible) setActive(0);
        }}
      >
        <div class="chat-object-picker-head">
          <span>Tickets</span>
          <span class="chat-object-picker-hint">↑↓ · ↵</span>
        </div>
        <Show
          when={matches().length > 0}
          fallback={
            <p class="chat-object-picker-empty">
              {props.tickets.length
                ? `No Tickets matching “${query()}”.`
                : "No Tickets in this Project yet."}
            </p>
          }
        >
          <ul role="presentation" class="chat-object-picker-list">
            <For each={matches()}>
              {(ticket, index) => {
                const stageInfo = () =>
                  resolveOrchestratorTicketStage(ticket, props.reviewTicketID);
                return (
                  <li role="presentation">
                    <button
                      type="button"
                      role="option"
                      tabindex="-1"
                      id={`${id}-${ticket.id}`}
                      class="chat-object-option"
                      aria-selected={active() === index() ? "true" : "false"}
                      onPointerDown={(event) => event.preventDefault()}
                      onPointerMove={() => setActive(index())}
                      onClick={() => choose(ticket)}
                    >
                      <span
                        class="orchestrator-stage-dot"
                        data-stage={stageInfo().stage}
                        aria-hidden="true"
                      />
                      <span class="orchestrator-ticket-ref">{ticketReference(ticket.id)}</span>
                      <span class="chat-object-option-title">{ticket.title}</span>
                      <span class="chat-object-option-stage">{stageInfo().label}</span>
                    </button>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
      </div>
    </span>
  );
}
