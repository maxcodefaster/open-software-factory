import { type JSX, Portal } from "@solidjs/web";
import { createEffect, createSignal, For, Show } from "solid-js";
import { plainFailureMessage } from "../command-error";
import { Icon } from "../icon";
import { bindPopoverKeyboard } from "../popover-keyboard";
import type { Epic } from "../projects/contracts";
import { forgejoSsoURL } from "../source-review";
import type { TicketHeaderAction } from "./ticket-action-bar";
import type { TicketDependencyPickerProps } from "./ticket-dependencies";

type ActionView = "actions" | "epic" | "dependency" | "diagnostics" | "request";

export function TicketSecondaryActions(props: {
  epics: readonly Epic[];
  epicID: string | null | undefined;
  pending: boolean;
  pullRequestUrl: string | undefined;
  failure: string | undefined;
  cleanupError: string | undefined;
  canStop: boolean;
  onAssignEpic(id: string | null): void;
  onStop(): void;
  dependencies: TicketDependencyPickerProps;
  trashed: boolean;
  onTrash(): void;
  historyAvailable: boolean;
  historyOpen: boolean;
  onHistory(): void;
  technicalAvailable?: boolean | undefined;
  technicalOpen?: boolean | undefined;
  onTechnicalNotes?: (() => void) | undefined;
  converted: boolean;
  requestDetails?: JSX.Element;
  people?: JSX.Element;
  reviewSourceURL?: string | undefined;
  onReloadReview?: (() => void) | undefined;
  onRetryReview?: (() => void) | undefined;
  compactActions?: readonly TicketHeaderAction[];
}) {
  const [view, setView] = createSignal<ActionView | undefined>();
  const [query, setQuery] = createSignal("");
  let root: HTMLDivElement | undefined;
  let opener: HTMLButtonElement | undefined;
  let panel: HTMLDivElement | undefined;
  const panelID = `ticket-actions-${crypto.randomUUID()}`;
  const matches = (title: string) =>
    query()
      .toLocaleLowerCase()
      .trim()
      .split(/\s+/)
      .every((term) => title.toLocaleLowerCase().includes(term));
  const epics = () => props.epics.filter((candidate) => matches(candidate.title));
  const dependencies = () =>
    props.dependencies.candidates.filter((candidate) => matches(candidate.title));
  const gitURL = () => forgejoSsoURL(props.reviewSourceURL ?? props.pullRequestUrl);
  const show = (next: ActionView) => {
    setQuery("");
    setView(next);
  };
  const close = () => setView(undefined);
  const finish = () => {
    close();
    opener?.focus({ preventScroll: true });
  };
  createEffect(view, (shown) => {
    if (!shown) return;
    const position = () => {
      if (!opener || !panel) return;
      const anchor = opener.getBoundingClientRect();
      const above = Math.max(0, anchor.top - 12);
      const below = Math.max(0, innerHeight - anchor.bottom - 12);
      const width = panel.offsetWidth || 264;
      const height = Math.min(384, panel.scrollHeight || 240);
      const opensAbove = below < height && above > below;
      panel.dataset["placement"] = opensAbove ? "above" : "below";
      panel.style.maxHeight = `${Math.min(384, opensAbove ? above : below)}px`;
      // Anchor flush to the right edge of the three-dot button so the menu expands
      // cleanly downward-left without jumping or clipping off the right edge.
      const desiredLeft = anchor.right - width;
      panel.style.left = `${Math.max(8, Math.min(desiredLeft, innerWidth - width - 8))}px`;
      panel.style.top = `${opensAbove ? anchor.top - Math.min(height, above) - 4 : anchor.bottom + 4}px`;
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    const isInsideNestedPopover = (target: Node | null) => {
      if (!panel || !(target instanceof Node)) return false;
      for (const trigger of panel.querySelectorAll<HTMLElement>(
        '[aria-expanded="true"][aria-controls]',
      )) {
        const controlledID = trigger.getAttribute("aria-controls");
        const controlled = controlledID ? document.getElementById(controlledID) : null;
        if (controlled?.contains(target)) return true;
      }
      return target instanceof Element && Boolean(target.closest(".ticket-person-picker"));
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!root?.contains(target) && !panel?.contains(target) && !isInsideNestedPopover(target)) {
        close();
      }
    };
    const closeWhenFocusLeaves = () => {
      if (isInsideNestedPopover(document.activeElement)) return;
      close();
    };
    window.addEventListener("pointerdown", outside);
    const dispose = panel ? bindPopoverKeyboard(panel, opener, closeWhenFocusLeaves) : undefined;
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("pointerdown", outside);
      dispose?.();
    };
  });
  return (
    <div class="ticket-secondary-actions" ref={root}>
      <button
        type="button"
        class="workspace-action workspace-menu-trigger"
        ref={opener}
        aria-label="Ticket actions"
        title="Ticket actions"
        aria-haspopup="menu"
        aria-expanded={view() ? "true" : "false"}
        aria-controls={panelID}
        onClick={() => (view() ? close() : show("actions"))}
      >
        <Icon name="more" />
      </button>
      <Show when={view()}>
        <Portal>
          {/* The portal sits outside the page landmarks; the region keeps the menu inside one. */}
          <section aria-label="Ticket actions menu">
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: The role is menu or dialog by view. */}
            <div
              class="ticket-action-menu"
              ref={panel}
              id={panelID}
              role={view() === "actions" ? "menu" : "dialog"}
              aria-label={
                view() === "actions"
                  ? "Ticket actions"
                  : view() === "epic"
                    ? "Assign to Epic"
                    : view() === "dependency"
                      ? "Add dependency"
                      : view() === "request"
                        ? "Request details"
                        : "Diagnostics"
              }
            >
              <Show when={view() === "actions"}>
                <div class="ticket-menu-people-row">{props.people}</div>
                <For each={props.compactActions ?? []} keyed={(action) => action.id}>
                  {(action) => (
                    <button
                      type="button"
                      role="menuitem"
                      class="quiet-button ticket-compact-action"
                      disabled={action().disabled}
                      title={action().title}
                      onClick={() => {
                        finish();
                        action().run();
                      }}
                    >
                      <span>{action().label}</span>
                    </button>
                  )}
                </For>
                <Show when={props.onReloadReview}>
                  <button
                    type="button"
                    role="menuitem"
                    class="quiet-button"
                    onClick={() => {
                      finish();
                      props.onReloadReview?.();
                    }}
                  >
                    <Icon name="history" />
                    <span>Reload review</span>
                  </button>
                </Show>
                <Show when={props.onRetryReview}>
                  <button
                    type="button"
                    role="menuitem"
                    class="quiet-button"
                    disabled={props.pending}
                    onClick={() => {
                      finish();
                      props.onRetryReview?.();
                    }}
                  >
                    <Icon name="agent" />
                    <span>Retry auto-review</span>
                  </button>
                </Show>
                <Show when={props.requestDetails}>
                  <button
                    type="button"
                    role="menuitem"
                    class="quiet-button"
                    onClick={() => show("request")}
                  >
                    <Icon name="ticket" />
                    <span>Request details</span>
                  </button>
                </Show>
                <Show when={props.technicalAvailable && props.onTechnicalNotes}>
                  <button
                    type="button"
                    role="menuitem"
                    class="quiet-button"
                    aria-expanded={props.technicalOpen ? "true" : "false"}
                    onClick={() => {
                      props.onTechnicalNotes?.();
                      close();
                    }}
                  >
                    <Icon name="file" />
                    <span>Technical notes</span>
                  </button>
                </Show>
                <Show when={props.historyAvailable}>
                  <button
                    type="button"
                    role="menuitem"
                    class="quiet-button history-trigger"
                    aria-expanded={props.historyOpen ? "true" : "false"}
                    onClick={() => {
                      props.onHistory();
                      close();
                    }}
                  >
                    <Icon name="history" />
                    <span>History</span>
                  </button>
                </Show>
                <Show when={!props.converted}>
                  <button
                    type="button"
                    role="menuitem"
                    class="quiet-button"
                    disabled={props.pending || props.trashed}
                    onClick={() => show("epic")}
                  >
                    <Icon name="epic" />
                    <span>Assign to Epic…</span>
                    <Icon name="chevron" />
                  </button>
                  <Show when={!props.trashed && props.dependencies.candidates.length}>
                    <button
                      type="button"
                      role="menuitem"
                      class="quiet-button"
                      disabled={props.pending || props.dependencies.admitted}
                      onClick={() => show("dependency")}
                    >
                      <Icon name="link" />
                      <span>
                        {props.dependencies.admitted
                          ? "Dependencies are fixed once work starts"
                          : "Add dependency…"}
                      </span>
                      <Show when={!props.dependencies.admitted}>
                        <Icon name="chevron" />
                      </Show>
                    </button>
                  </Show>
                  <Show when={gitURL()}>
                    {(href) => (
                      <a role="menuitem" href={href()} target="_blank" rel="noreferrer">
                        <Icon name="external" />
                        <span>Open in Git</span>
                      </a>
                    )}
                  </Show>
                  <Show when={props.canStop}>
                    <button
                      type="button"
                      role="menuitem"
                      class="quiet-button"
                      disabled={props.pending}
                      onClick={() => {
                        props.onStop();
                        finish();
                      }}
                    >
                      <Icon name="stop" />
                      <span>Stop implementation</span>
                    </button>
                  </Show>
                  <Show when={props.failure || props.cleanupError}>
                    <button
                      type="button"
                      role="menuitem"
                      class="quiet-button"
                      onClick={() => show("diagnostics")}
                    >
                      <Icon name="settings" />
                      <span>Diagnostics</span>
                    </button>
                  </Show>
                  <Show when={!props.trashed}>
                    <hr class="ticket-menu-separator" />
                    <button
                      type="button"
                      role="menuitem"
                      class="danger-link"
                      disabled={props.pending}
                      onClick={() => {
                        props.onTrash();
                        finish();
                      }}
                    >
                      <Icon name="trash" />
                      <span>Move to Trash</span>
                    </button>
                  </Show>
                </Show>
              </Show>
              <Show when={view() !== "actions"}>
                <header class="ticket-picker-header">
                  <button
                    type="button"
                    class="bare-icon"
                    aria-label="Back to Ticket actions"
                    onClick={() => show("actions")}
                  >
                    <Icon name="chevron" />
                  </button>
                  <span>
                    {view() === "epic"
                      ? "Assign to Epic"
                      : view() === "dependency"
                        ? "Add dependency"
                        : view() === "request"
                          ? "Request details"
                          : "Diagnostics"}
                  </span>
                </header>
                <Show when={view() === "request"}>{props.requestDetails}</Show>
                <Show when={view() === "epic" || view() === "dependency"}>
                  <div class="ticket-picker-search">
                    <Icon name="search" />
                    <input
                      type="search"
                      aria-label={view() === "epic" ? "Search Epics" : "Search Tickets"}
                      placeholder={view() === "epic" ? "Search Epics…" : "Search Tickets…"}
                      value={query()}
                      onInput={(event) => setQuery(event.currentTarget.value)}
                    />
                  </div>
                  <div class="ticket-picker-options">
                    <Show when={view() === "epic"}>
                      <Show when={!query().trim()}>
                        <button
                          type="button"
                          class="quiet-button"
                          data-popover-option
                          aria-pressed={!props.epicID ? "true" : "false"}
                          disabled={props.pending || props.trashed}
                          onClick={() => {
                            props.onAssignEpic(null);
                            finish();
                          }}
                        >
                          <span>No Epic</span>
                          <Show when={!props.epicID}>
                            <Icon name="check" />
                          </Show>
                        </button>
                      </Show>
                      <For each={epics()}>
                        {(candidate) => (
                          <button
                            type="button"
                            class="quiet-button"
                            data-popover-option
                            aria-pressed={props.epicID === candidate.id ? "true" : "false"}
                            disabled={props.pending || props.trashed}
                            onClick={() => {
                              props.onAssignEpic(candidate.id);
                              finish();
                            }}
                          >
                            <span>{candidate.title}</span>
                            <Show when={props.epicID === candidate.id}>
                              <Icon name="check" />
                            </Show>
                          </button>
                        )}
                      </For>
                      <Show when={query().trim() && !epics().length}>
                        <p class="ticket-picker-empty">No matching Epics</p>
                      </Show>
                    </Show>
                    <Show when={view() === "dependency"}>
                      <For each={dependencies()}>
                        {(candidate) => (
                          <button
                            type="button"
                            class="quiet-button"
                            data-popover-option
                            disabled={props.pending || props.trashed || props.dependencies.admitted}
                            onClick={async () => {
                              if (await props.dependencies.onAdd(candidate.id)) finish();
                            }}
                          >
                            <span>{candidate.title}</span>
                          </button>
                        )}
                      </For>
                      <Show when={!dependencies().length}>
                        <p class="ticket-picker-empty">No matching Tickets</p>
                      </Show>
                      <p class="ticket-picker-empty">
                        Tickets that already depend on this one are not listed.
                      </p>
                    </Show>
                  </div>
                </Show>
                <Show when={view() === "diagnostics"}>
                  <div class="ticket-diagnostics">
                    <Show when={props.failure}>
                      <p>{plainFailureMessage(props.failure ?? "")}</p>
                    </Show>
                    <Show when={props.cleanupError}>
                      <p>Resource cleanup: {props.cleanupError}</p>
                    </Show>
                  </div>
                </Show>
              </Show>
            </div>
          </section>
        </Portal>
      </Show>
    </div>
  );
}
