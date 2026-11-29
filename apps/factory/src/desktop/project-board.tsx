import type { Accessor, Setter, SourceAccessor } from "solid-js";
import { createEffect, Show, untrack } from "solid-js";
import type { DesktopBackgroundKey } from "#interface-domain/background";
import type { BoardStage } from "#interface-domain/ticket-board";
import type { PrerequisiteView } from "#ticket-domain/dependency";
import type { DesktopBackground } from "../artworks";
import type { Change, PersonalTicketDraft, Ticket } from "../change/contracts";
import { Icon } from "../icon";
import type { InboxItem } from "../inbox/contracts";
import type { Epic } from "../projects/contracts";
import type { createProjectPlanning } from "../projects/planning";
import { ticketReference } from "../projects/ticket-content";
import type { EpicEdit } from "../tickets/epic-controls";
import { TicketBoardContents } from "../tickets/ticket-board";
import { type ContextMenuItem, ContextMenuPopover, createContextMenu } from "../ui/context-menu";
import { DesktopEmpty } from "../workspace-chrome";
import type { WorkspaceTab } from "../workspace-tabs";
import type { DesktopProject } from "./contracts";
import { HomeBrainDump } from "./home-brain-dump";
import { writeDockDragPayload } from "./top-dock";
import { WallpaperPickerPopover } from "./wallpaper-picker-popover";
import type { DesktopMenuOverlay } from "./window-state-machine";

export interface ProjectBoardModel {
  workspaceVisible: SourceAccessor<boolean>;
  agentOverlay: () => boolean;
  setupVisible: () => boolean;
  selectedProject: Accessor<DesktopProject | undefined>;
  selectedProjectID: SourceAccessor<string | undefined>;
  projectsLoading: () => boolean;
  setProjectMenuOpen: (value: boolean | ((previous: boolean) => boolean)) => boolean;
  narrowViewport: Accessor<boolean>;
  railCollapsed: Accessor<boolean>;
  historyTickets: () => Ticket[];
  boardHasMore: () => boolean;
  ticketLimit: ReturnType<typeof createProjectPlanning>["ticketLimit"];
  boardHistoryOpen: SourceAccessor<boolean>;
  setBoardHistoryOpen: Setter<boolean>;
  history: ReturnType<typeof createProjectPlanning>["history"];
  historyLimit: ReturnType<typeof createProjectPlanning>["historyLimit"];
  boardPageLoading: () => boolean;
  setHistoryLimit: ReturnType<typeof createProjectPlanning>["setHistoryLimit"];
  setTicketLimit: ReturnType<typeof createProjectPlanning>["setTicketLimit"];
  boardPageLabel: () => string;
  foundTickets: ReturnType<typeof createProjectPlanning>["foundTickets"];
  setFind: ReturnType<typeof createProjectPlanning>["setFind"];
  boardStatus: (ticket: Ticket) => string;
  selectTicket: (
    ticketID: string,
    fromInbox?: boolean,
    read?: boolean,
    publish?: boolean,
    initialArtifactMode?: "none" | "document",
  ) => void;
  openTicketBeside: (ticketID: string) => void;
  openTicketThread?: (ticketID: string) => void;
  changes?: () => readonly Change[];
  trashTicket: (ticket: Ticket) => Promise<void>;
  needsYouItems: () => readonly InboxItem[];
  openInboxItem: (item: InboxItem, beside?: boolean) => Promise<void>;
  archiveInboxItem: (item: InboxItem) => Promise<void>;
  askFromHome: (message: string) => Promise<void>;
  chatOpen: () => boolean;
  openOrchestrator: () => void;
  saveDirectTicket: (title: string, description: string) => Promise<boolean>;
  pending: () => boolean;
  openTicketDraft: (proposed?: PersonalTicketDraft, stage?: "inbox" | "ready") => void;
  openWorkspaceTab: (tab: WorkspaceTab, publish?: boolean) => void;
  activeMenu: Accessor<DesktopMenuOverlay>;
  setActiveMenu: (menu: DesktopMenuOverlay) => void;
  toggleMenu: (menu: Exclude<DesktopMenuOverlay, "none">) => void;
  closeMenus: () => void;
  wallpaperControlElement: HTMLDivElement | undefined;
  boardMenuPopover: HTMLElement | undefined;
  wallpaperPopover: HTMLElement | undefined;
  canManageProject: () => boolean;
  backgroundSaves: SourceAccessor<Record<string, boolean>>;
  backgroundChoices: SourceAccessor<DesktopBackground[]>;
  backgroundPickerExpanded: Accessor<boolean>;
  desktopBackgroundKey: () => DesktopBackgroundKey;
  chooseDesktopBackground: (key: DesktopBackgroundKey) => Promise<void>;
  setBackgroundPickerExpanded: (value: boolean | ((previous: boolean) => boolean)) => boolean;
  scopedTickets: () => Ticket[];
  epicList: () => {
    readonly id: string;
    readonly projectId: string;
    readonly parentId: string | null;
    readonly title: string;
    readonly description: string;
    readonly version: number;
    readonly createdBy: string;
    readonly createdAt: number;
    readonly updatedAt: number;
  }[];
  lane: (ticket: Ticket) => BoardStage | "history";
  selectedTicketID: SourceAccessor<string | undefined>;
  blockersFor: (ticketID: string) => PrerequisiteView[];
  selectedEpicID: ReturnType<typeof createProjectPlanning>["selectedEpicID"];
  setSelectedEpicID: ReturnType<typeof createProjectPlanning>["setSelectedEpicID"];
  saveEpic: (input: EpicEdit, current?: Epic) => Promise<boolean>;
  tickets: ReturnType<typeof createProjectPlanning>["tickets"];
}

export function ProjectBoard(props: { model: ProjectBoardModel; visible?: boolean }) {
  // The model identity is stable; its accessors retain live state.
  const model = untrack(() => props.model);
  const contextMenu = createContextMenu();

  const isVisible = () => (props.visible !== undefined ? props.visible : !model.workspaceVisible());

  // Quiet keyboard shortcut "N" on Home to open the Blank Living Ticket Canvas without AI.
  createEffect(
    () => isVisible() && Boolean(model.selectedProject()),
    (active) => {
      if (!active || typeof window === "undefined") return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (
          event.defaultPrevented ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.key.toLowerCase() !== "n"
        )
          return;
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        )
          return;
        if (model.activeMenu() !== "none") return;
        event.preventDefault();
        model.openTicketDraft();
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
  );

  function openCanvasContextMenu(event: MouseEvent) {
    if (!model.selectedProject()) return;
    if (
      (event.target as HTMLElement | null)?.closest(
        ".ticket-card, .home-brain-dump, .home-spotlight-matches, .home-history-bar, .home-wallpaper-anchor, button, input, textarea, a",
      )
    )
      return;
    contextMenu.open(event, "Home actions", [
      {
        kind: "action",
        id: "toggle-history",
        label: model.boardHistoryOpen() ? "Show active work" : "Show history",
        icon: "history",
        onSelect: () => model.setBoardHistoryOpen((open) => !open),
      },
      {
        kind: "action",
        id: "wallpaper",
        label: "Change wallpaper",
        icon: "preview",
        onSelect: () => model.setActiveMenu("wallpaper-menu"),
      },
      { kind: "separator", id: "sep-trash" },
      {
        kind: "action",
        id: "trash",
        label: "Open Trash",
        icon: "trash",
        onSelect: () => model.openWorkspaceTab({ id: "trash", view: "trash", label: "Trash" }),
      },
    ]);
  }

  function openCardContextMenu(event: MouseEvent, ticket: Ticket) {
    const ref = ticketReference(ticket.id);
    const projectID = model.selectedProjectID();
    const items: ContextMenuItem[] = [
      {
        kind: "action",
        id: "open-spec",
        label: "Open ticket",
        icon: "ticket",
        onSelect: () => model.selectTicket(ticket.id, false, true, true, "document"),
      },
      {
        kind: "action",
        id: "open-beside",
        label: "Open side by side",
        icon: "ticket",
        onSelect: () => model.openTicketBeside(ticket.id),
      },
      {
        kind: "action",
        id: "open-chat",
        label: "Open ticket chat",
        icon: "agent",
        onSelect: () => {
          if (model.openTicketThread) model.openTicketThread(ticket.id);
          else model.selectTicket(ticket.id, false, true, true, "none");
        },
      },
      { kind: "separator", id: "sep-copy" },
      {
        kind: "action",
        id: "copy-ref",
        label: `Copy ${ref}`,
        icon: "ticket",
        onSelect: () => void navigator.clipboard?.writeText(ref),
      },
    ];
    if (projectID) {
      items.push({
        kind: "action",
        id: "copy-link",
        label: "Copy link",
        icon: "link",
        onSelect: () =>
          void navigator.clipboard?.writeText(
            `${location.origin}/projects/${encodeURIComponent(projectID)}/tickets/${encodeURIComponent(ticket.id)}`,
          ),
      });
    }
    if (!ticket.trashedAt) {
      items.push(
        { kind: "separator", id: "sep-trash" },
        {
          kind: "action",
          id: "move-to-trash",
          label: "Move to Trash",
          icon: "trash",
          danger: true,
          onSelect: () => void model.trashTicket(ticket),
        },
      );
    }
    contextMenu.open(event, `${ref} actions`, items);
  }

  return (
    <section
      class="kanban-desktop"
      aria-label="Ticket board"
      tabindex="-1"
      hidden={!isVisible()}
      inert={!isVisible()}
      onContextMenu={openCanvasContextMenu}
    >
      <Show
        when={model.selectedProject()}
        fallback={
          model.projectsLoading() ? null : (
            <DesktopEmpty onChoose={() => model.setProjectMenuOpen(true)} />
          )
        }
      >
        {/* Popover anchor for WallpaperPicker triggered from canvas right-click or ⌘K */}
        <div
          class="home-wallpaper-anchor"
          ref={(element) => {
            model.wallpaperControlElement = element;
          }}
        >
          <Show when={model.activeMenu() === "wallpaper-menu"}>
            <WallpaperPickerPopover
              selectedProject={model.selectedProject}
              selectedProjectID={model.selectedProjectID}
              canManageProject={model.canManageProject}
              backgroundSaves={model.backgroundSaves}
              backgroundChoices={model.backgroundChoices}
              backgroundPickerExpanded={model.backgroundPickerExpanded}
              desktopBackgroundKey={model.desktopBackgroundKey}
              chooseDesktopBackground={model.chooseDesktopBackground}
              setBackgroundPickerExpanded={model.setBackgroundPickerExpanded}
              popoverRef={(element) => {
                model.wallpaperPopover = element;
              }}
            />
          </Show>
        </div>

        {/* Whisper-quiet History Pill Bar (only when viewing History) */}
        <Show when={model.boardHistoryOpen()}>
          <div class="home-history-bar-wrap">
            <div class="home-history-bar" role="status">
              <Icon name="history" />
              <span>Viewing History</span>
              <span class="home-history-sep" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                class="home-history-return"
                onClick={() => model.setBoardHistoryOpen(false)}
              >
                Return to Active work
              </button>
            </div>
          </div>
        </Show>

        {/* 1. 4-Column Floating Translucent Board Overview — 100% free wallpaper from top */}
        <TicketBoardContents
          tickets={model.scopedTickets()}
          epics={model.epicList()}
          archivedTickets={model.historyTickets()}
          historyOpen={model.boardHistoryOpen()}
          pending={model.pending()}
          selectedTicketID={model.selectedTicketID()}
          stage={model.lane}
          status={model.boardStatus}
          blockers={model.blockersFor}
          reference={ticketReference}
          onSelect={model.selectTicket}
          onCreateTicket={() => model.openTicketDraft()}
          needsYouItems={model.needsYouItems()}
          onOpenInboxItem={(item, beside) => void model.openInboxItem(item, beside)}
          onCardContextMenu={openCardContextMenu}
          onCardDragStart={(event, ticket) =>
            writeDockDragPayload(event, { kind: "ticket", ticketID: ticket.id })
          }
          epicID={model.selectedEpicID()}
          onEpic={model.setSelectedEpicID}
          onSaveEpic={model.saveEpic}
          canCreateEpic={false}
          ticketsIncomplete={
            model.tickets.completeness() !== "complete" ||
            model.history.completeness() !== "complete" ||
            (model.tickets.data()?.length ?? 0) > model.ticketLimit() ||
            (model.history.data()?.length ?? 0) > model.historyLimit()
          }
          loadingMore={
            model.tickets.completeness() !== "complete" ||
            model.history.completeness() !== "complete"
          }
          onLoadMore={() => {
            model.setTicketLimit((limit) => limit + 200);
            model.setHistoryLimit((limit) => limit + 50);
          }}
        />

        {/* 2. Bottom-Center Floating Composer (NEVER rendered when Chat is open — zero double inputs) */}
        <Show when={!model.chatOpen()}>
          <div class="home-bottom-composer-dock">
            <HomeBrainDump
              projectID={model.selectedProjectID()}
              projectName={model.selectedProject()?.name}
              busy={model.pending()}
              tickets={model.scopedTickets()}
              changes={model.changes?.()}
              needsYouCount={model.needsYouItems().length}
              onOpenOrchestrator={model.openOrchestrator}
              onOpenTicket={(ticketID, beside) => {
                if (beside) model.openTicketBeside(ticketID);
                else model.selectTicket(ticketID);
              }}
              onOpenThread={(ticketID) => {
                if (model.openTicketThread) model.openTicketThread(ticketID);
                else model.selectTicket(ticketID);
              }}
              onAskOrchestrator={model.askFromHome}
            />
          </div>
        </Show>

        {/* Subtle Load-More Footer (only when boardHasMore is true) */}
        <Show when={model.boardHasMore()}>
          <div class="home-board-more">
            <button
              type="button"
              class="home-board-more-button"
              disabled={model.boardPageLoading()}
              onClick={() => {
                if (model.boardHistoryOpen()) model.setHistoryLimit((limit) => limit + 50);
                else model.setTicketLimit((limit) => limit + 200);
              }}
            >
              {model.boardPageLabel()}
            </button>
          </div>
        </Show>
      </Show>
      <ContextMenuPopover state={contextMenu.state} onClose={contextMenu.close} />
    </section>
  );
}
