import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { Ticket } from "../change/contracts";
import { Icon, type IconName } from "../icon";
import { ticketReference } from "../projects/ticket-content";
import { setThemePreference, type ThemePreference, themePreference } from "../theme";
import "./command-palette.css";

export type CommandPaletteEntry = {
  id: string;
  group: "Tickets" | "Actions" | "Spaces" | "Projects";
  label: string;
  meta?: string;
  shortcut?: string;
  icon: IconName;
  keywords: string;
  run: () => void;
};

export interface CommandPaletteProps {
  open: () => boolean;
  onClose: () => void;
  selectedProject: () => { readonly id: string; readonly name: string } | undefined;
  projects: () => readonly {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
  }[];
  tickets: () => readonly Ticket[];
  boardStatus: (ticket: Ticket) => string;
  canDevelop: () => boolean;
  hasLiveApp: () => boolean;
  boardHistoryOpen: () => boolean;
  onSelectTicket: (ticketID: string) => void;
  onSelectProject: (projectID: string) => void;
  onOpenBoard: () => void;
  onOpenWiki: () => void;
  onOpenLiveApp: () => void;
  onOpenIDE: () => void;
  onOpenSettings: () => void;
  onNewChat: () => void;
  onNewTicket: () => void;
  onToggleHistory: () => void;
  onOpenWallpaper: () => void;
  onOpenTrash: () => void;
  onOpenShortcuts?: (() => void) | undefined;
}

const isMac = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform ?? "");

export function CommandPalette(props: CommandPaletteProps) {
  let dialog: HTMLDialogElement | undefined;
  let searchInput: HTMLInputElement | undefined;
  let opener: HTMLElement | null = null;
  const [query, setQuery] = createSignal("");
  const [activeIndex, setActiveIndex] = createSignal(0);

  const modKey = () => (isMac() ? "⌘" : "Ctrl+");

  const allEntries = createMemo<CommandPaletteEntry[]>(() => {
    const entries: CommandPaletteEntry[] = [];
    const project = props.selectedProject();

    if (project) {
      entries.push(
        {
          id: "action:new-chat",
          group: "Actions",
          label: "Factory Assistant",
          meta: project.name,
          shortcut: `${modKey()}J`,
          icon: "agent",
          keywords: "assistant orchestrator chat conversation ask ai message",
          run: props.onNewChat,
        },
        {
          id: "action:new-ticket",
          group: "Actions",
          label: "New ticket",
          meta: project.name,
          shortcut: "N",
          icon: "plus",
          keywords: "new ticket idea brain dump create issue feature bug request",
          run: props.onNewTicket,
        },
        {
          id: "action:toggle-history",
          group: "Actions",
          label: props.boardHistoryOpen() ? "Show active work" : "Show completed history",
          meta: project.name,
          icon: "history",
          keywords: "history archive completed done closed tickets board",
          run: props.onToggleHistory,
        },
        {
          id: "action:wallpaper",
          group: "Actions",
          label: "Change wallpaper",
          meta: "Appearance",
          icon: "preview",
          keywords: "wallpaper background theme appearance art",
          run: props.onOpenWallpaper,
        },
        ...(
          [
            {
              id: "system" as const,
              label: "Appearance: System",
              keywords: "appearance theme dark light system auto mode",
            },
            {
              id: "light" as const,
              label: "Appearance: Light",
              keywords: "appearance theme light bright day mode",
            },
            {
              id: "dark" as const,
              label: "Appearance: Dark",
              keywords: "appearance theme dark night mode glass",
            },
          ] satisfies readonly { id: ThemePreference; label: string; keywords: string }[]
        ).map((option) => ({
          id: `action:theme:${option.id}`,
          group: "Actions" as const,
          label: option.label,
          meta: themePreference() === option.id ? "Active" : "Appearance",
          icon: "preview" as const,
          keywords: option.keywords,
          run: () => setThemePreference(option.id),
        })),
        {
          id: "action:trash",
          group: "Actions",
          label: "Open Trash",
          meta: project.name,
          icon: "trash",
          keywords: "trash deleted restore tickets bin",
          run: props.onOpenTrash,
        },
        ...(props.onOpenShortcuts
          ? [
              {
                id: "action:shortcuts",
                group: "Actions" as const,
                label: "Keyboard shortcuts",
                meta: "Help",
                shortcut: "?",
                icon: "search" as const,
                keywords: "keyboard shortcuts hotkeys keys help reference",
                run: props.onOpenShortcuts,
              },
            ]
          : []),
      );
    }

    if (project) {
      entries.push(
        {
          id: "space:board",
          group: "Spaces",
          label: "Home",
          meta: project.name,
          icon: "home",
          keywords: "home board kanban tickets overview lanes",
          run: props.onOpenBoard,
        },
        {
          id: "space:wiki",
          group: "Spaces",
          label: "Wiki",
          meta: project.name,
          icon: "knowledge",
          keywords: "wiki docs documentation knowledge pages",
          run: props.onOpenWiki,
        },
      );
      if (props.hasLiveApp()) {
        entries.push({
          id: "space:live-app",
          group: "Spaces",
          label: "Preview",
          meta: project.name,
          icon: "preview",
          keywords: "live app preview running main production",
          run: props.onOpenLiveApp,
        });
      }
      if (props.canDevelop()) {
        entries.push({
          id: "space:my-ide",
          group: "Spaces",
          label: "IDE",
          meta: project.name,
          icon: "ide",
          keywords: "my ide editor code workspace",
          run: props.onOpenIDE,
        });
      }
    }

    entries.push({
      id: "space:settings",
      group: "Spaces",
      label: "Settings",
      meta: "Preferences & project setup",
      icon: "settings",
      keywords: "settings preferences models environments members security account",
      run: props.onOpenSettings,
    });

    const activeTickets = props.tickets().filter((t) => !t.trashedAt && !t.convertedToEpicId);
    for (const ticket of activeTickets) {
      const ref = ticketReference(ticket.id);
      const status = props.boardStatus(ticket);
      entries.push({
        id: `ticket:${ticket.id}`,
        group: "Tickets",
        label: ticket.title,
        meta: `${ref} · ${status}`,
        icon: "ticket",
        keywords: `${ref} ${ticket.title} ${status} ticket`,
        run: () => props.onSelectTicket(ticket.id),
      });
    }

    const otherProjects = props.projects().filter((p) => p.id !== project?.id);
    for (const candidate of otherProjects) {
      entries.push({
        id: `project:${candidate.id}`,
        group: "Projects",
        label: `Switch to ${candidate.name}`,
        meta: candidate.slug,
        icon: "folder",
        keywords: `project switch ${candidate.name} ${candidate.slug}`,
        run: () => props.onSelectProject(candidate.id),
      });
    }

    return entries;
  });

  const filtered = createMemo(() => {
    const terms = query().trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const entries = allEntries();
    if (terms.length === 0) {
      const topTickets = entries.filter((e) => e.group === "Tickets").slice(0, 5);
      const actionsAndSpaces = entries.filter((e) => e.group === "Actions" || e.group === "Spaces");
      const projects = entries.filter((e) => e.group === "Projects").slice(0, 3);
      return [...actionsAndSpaces, ...topTickets, ...projects];
    }
    return entries.filter((entry) => {
      const hay = `${entry.label} ${entry.meta ?? ""} ${entry.keywords}`.toLocaleLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  });

  createEffect(
    () => filtered().length,
    () => {
      setActiveIndex(0);
    },
  );

  createEffect(props.open, (isOpen) => {
    const el = dialog;
    if (!el) return;
    if (isOpen) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery("");
      setActiveIndex(0);
      if (!el.open) el.showModal();
      queueMicrotask(() => searchInput?.focus({ preventScroll: true }));
    } else if (el.open) {
      el.close();
      opener?.focus({ preventScroll: true });
      opener = null;
    }
  });

  onCleanup(() => {
    if (dialog?.open) dialog.close();
  });

  function activate(entry: CommandPaletteEntry) {
    props.onClose();
    entry.run();
  }

  function handleKeyDown(event: KeyboardEvent) {
    const list = filtered();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (list.length > 0) setActiveIndex((i) => (i + 1) % list.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (list.length > 0) setActiveIndex((i) => (i - 1 + list.length) % list.length);
    } else if (event.key === "Enter") {
      const selected = list[activeIndex()];
      if (selected) {
        event.preventDefault();
        activate(selected);
      }
    }
  }

  return (
    <dialog
      ref={dialog}
      class="command-palette"
      aria-label="Quick jump"
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        if (event.target === dialog) props.onClose();
      }}
    >
      <div class="command-palette-surface">
        <label class="command-palette-search">
          <Icon name="search" />
          <input
            ref={searchInput}
            type="search"
            value={query()}
            placeholder="Jump to a ticket, space, or action…"
            aria-label="Jump to a ticket, space, or action"
            autocomplete="off"
            spellcheck={false}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <kbd class="command-palette-esc">Esc</kbd>
        </label>

        <div class="command-palette-results" role="listbox" aria-label="Quick jump results">
          <Show
            when={filtered().length > 0}
            fallback={
              <p class="command-palette-empty" role="status">
                No matches for "{query().trim()}".
              </p>
            }
          >
            <For each={filtered()} keyed={(entry) => entry.id}>
              {(entry, index) => {
                const isFirstInGroup = () =>
                  index() === 0 || filtered()[index() - 1]?.group !== entry().group;
                const isActive = () => index() === activeIndex();
                return (
                  <>
                    <Show when={isFirstInGroup()}>
                      <div class="command-palette-group">{entry().group}</div>
                    </Show>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isActive() ? "true" : "false"}
                      class="command-palette-option"
                      data-selected={isActive() ? "true" : "false"}
                      onMouseEnter={() => setActiveIndex(index())}
                      onClick={() => activate(entry())}
                    >
                      <span class="command-palette-option-icon" aria-hidden="true">
                        <Icon name={entry().icon} />
                      </span>
                      <span class="command-palette-option-label">{entry().label}</span>
                      <Show when={entry().meta}>
                        {(meta) => <span class="command-palette-option-meta">{meta()}</span>}
                      </Show>
                      <Show when={entry().shortcut}>
                        {(shortcut) => <kbd class="command-palette-kbd">{shortcut()}</kbd>}
                      </Show>
                    </button>
                  </>
                );
              }}
            </For>
          </Show>
        </div>

        <footer class="command-palette-footer" aria-hidden="true">
          <span>↑↓ Navigate</span>
          <span>↵ Open</span>
          <span>{modKey()}K Quick jump</span>
          <span>{modKey()}J Assistant</span>
        </footer>
      </div>
    </dialog>
  );
}
