import type { Change, Ticket } from "../change/contracts";
import type { DeliveryView } from "../delivery/contracts";
import type { WorkspaceTab } from "../workspace-tabs";

export type DesktopSpaceKind =
  | "board"
  | "wiki"
  | "live-app"
  | "my-ide"
  | "chat"
  | "ticket"
  | "settings"
  | "ticket-draft"
  | "epic-proposal"
  | "trash"
  | "inbox";

export type TicketArtifactMode = "none" | "document" | "preview" | "ide" | "split-ide-preview";
export type RuntimeSplitMode = "none" | "ide-preview";
export type SplitPaneSlot = "board" | "document" | "ide" | "preview" | "chat";

export interface SplitLayout {
  readonly split: boolean;
  readonly primary: SplitPaneSlot | null;
  readonly secondary: SplitPaneSlot | null;
  readonly primaryLabel: string;
  readonly secondaryLabel: string;
  readonly defaultRatio: number;
}

function paneLabel(slot: SplitPaneSlot, space: DesktopSpaceKind, ticketLabel?: string): string {
  switch (slot) {
    case "board":
      return "Home";
    case "chat":
      return space === "ticket" ? "Ticket chat" : "Assistant";
    case "ide":
      return space === "ticket" ? "Branch IDE" : "IDE";
    case "preview":
      return space === "ticket" ? "Branch Preview" : "Preview";
    case "document":
      if (space === "ticket") return ticketLabel ?? "Ticket";
      if (space === "wiki") return "Wiki";
      if (space === "settings") return "Settings";
      if (space === "trash") return "Trash";
      if (space === "ticket-draft") return "New ticket";
      if (space === "epic-proposal") return "Epic proposal";
      if (space === "inbox") return "Inbox";
      return "Workspace";
  }
}

function isDocumentSpace(space: DesktopSpaceKind): boolean {
  return (
    space === "ticket" ||
    space === "wiki" ||
    space === "settings" ||
    space === "trash" ||
    space === "ticket-draft" ||
    space === "epic-proposal" ||
    space === "inbox"
  );
}

function validSecondaryPane(
  secondaryPane: SplitPaneSlot | null | undefined,
  primary: SplitPaneSlot,
  space: DesktopSpaceKind,
): SplitPaneSlot | null {
  if (!secondaryPane || secondaryPane === primary) return null;
  if (secondaryPane === "document" && !isDocumentSpace(space)) return null;
  return secondaryPane;
}

function maybeSwap(layout: SplitLayout, swapped?: boolean): SplitLayout {
  if (!swapped || !layout.split || !layout.primary || !layout.secondary) return layout;
  return {
    ...layout,
    primary: layout.secondary,
    secondary: layout.primary,
    primaryLabel: layout.secondaryLabel,
    secondaryLabel: layout.primaryLabel,
    defaultRatio: 100 - layout.defaultRatio,
  };
}

export function resolveDesktopSpace(
  workspaceVisible: boolean,
  activeTab: WorkspaceTab | undefined,
): DesktopSpaceKind {
  if (!workspaceVisible || !activeTab) return "board";
  switch (activeTab.view) {
    case "knowledge":
      return "wiki";
    case "ide":
      return "my-ide";
    case "preview":
      return "live-app";
    case "chat":
      return "chat";
    case "ticket":
      return "ticket";
    case "settings":
      return "settings";
    case "ticket-draft":
      return "ticket-draft";
    case "epic-proposal":
      return "epic-proposal";
    case "trash":
      return "trash";
    case "inbox":
      return "inbox";
  }
}

/**
 * Strict 1-Highlight Rule:
 * Returns at most ONE highlight key across all 3 zones of the Left Rail:
 * - Zone 1 tiles: "tile:board" | "tile:wiki" | "tile:live-app" | "tile:my-ide"
 * - Zone 2 rows: "ticket:<id>" | "chat:<contextId>"
 * - Zone 3 footer: "footer:settings"
 */
export function resolveRailHighlight(input: {
  space: DesktopSpaceKind;
  selectedTicketID: string | undefined;
  activeChatContextID: string | undefined;
}): string {
  switch (input.space) {
    case "board":
    case "ticket-draft":
    case "trash":
      return "tile:board";
    case "wiki":
      return "tile:wiki";
    case "live-app":
      return "tile:live-app";
    case "my-ide":
      return "tile:my-ide";
    case "settings":
      return "footer:settings";
    case "ticket":
      return input.selectedTicketID ? `ticket:${input.selectedTicketID}` : "tile:board";
    case "chat":
      return `chat:${input.activeChatContextID ?? "original"}`;
    case "epic-proposal":
      return input.selectedTicketID
        ? `ticket:${input.selectedTicketID}`
        : `chat:${input.activeChatContextID ?? "original"}`;
    case "inbox":
      return "tile:board";
  }
}

export function resolveSplitLayout(input: {
  space: DesktopSpaceKind;
  runtimeSplit: RuntimeSplitMode;
  ticketArtifactMode: TicketArtifactMode;
  ticketChatOpen: boolean;
  secondaryPane?: SplitPaneSlot | null | undefined;
  panesSwapped?: boolean | undefined;
  ticketLabel?: string;
}): SplitLayout {
  let base: SplitLayout;
  if (input.space === "board") {
    const companion = validSecondaryPane(input.secondaryPane, "board", input.space);
    if (companion === "chat") {
      base = {
        split: true,
        primary: "chat",
        secondary: "board",
        primaryLabel: paneLabel("chat", input.space, input.ticketLabel),
        secondaryLabel: "Home",
        defaultRatio: 32,
      };
    } else if (companion) {
      base = {
        split: true,
        primary: "board",
        secondary: companion,
        primaryLabel: "Home",
        secondaryLabel: paneLabel(companion, input.space, input.ticketLabel),
        defaultRatio: 56,
      };
    } else {
      base = {
        split: false,
        primary: "board",
        secondary: null,
        primaryLabel: "Home",
        secondaryLabel: "",
        defaultRatio: 50,
      };
    }
    return maybeSwap(base, input.panesSwapped);
  }
  if (input.space === "chat") {
    const companion = validSecondaryPane(input.secondaryPane, "chat", input.space);
    if (companion) {
      base = {
        split: true,
        primary: "chat",
        secondary: companion,
        primaryLabel: "Assistant",
        secondaryLabel: paneLabel(companion, input.space, input.ticketLabel),
        defaultRatio: 44,
      };
    } else {
      base = {
        split: false,
        primary: "chat",
        secondary: null,
        primaryLabel: "Assistant",
        secondaryLabel: "",
        defaultRatio: 50,
      };
    }
    return maybeSwap(base, input.panesSwapped);
  }
  if (input.space === "my-ide") {
    const companion =
      input.runtimeSplit === "ide-preview"
        ? "preview"
        : validSecondaryPane(input.secondaryPane, "ide", input.space);
    if (companion === "chat") {
      base = {
        split: true,
        primary: "chat",
        secondary: "ide",
        primaryLabel: paneLabel("chat", input.space, input.ticketLabel),
        secondaryLabel: "IDE",
        defaultRatio: 34,
      };
      return maybeSwap(base, input.panesSwapped);
    }
    base = companion
      ? {
          split: true,
          primary: "ide",
          secondary: companion,
          primaryLabel: "IDE",
          secondaryLabel: paneLabel(companion, input.space, input.ticketLabel),
          defaultRatio: 54,
        }
      : {
          split: false,
          primary: "ide",
          secondary: null,
          primaryLabel: "IDE",
          secondaryLabel: "",
          defaultRatio: 54,
        };
    return maybeSwap(base, input.panesSwapped);
  }
  if (input.space === "live-app") {
    const companion =
      input.runtimeSplit === "ide-preview"
        ? "ide"
        : validSecondaryPane(input.secondaryPane, "preview", input.space);
    if (companion === "chat") {
      base = {
        split: true,
        primary: "chat",
        secondary: "preview",
        primaryLabel: paneLabel("chat", input.space, input.ticketLabel),
        secondaryLabel: "Preview",
        defaultRatio: 34,
      };
      return maybeSwap(base, input.panesSwapped);
    }
    base =
      input.runtimeSplit === "ide-preview"
        ? {
            split: true,
            primary: "ide",
            secondary: "preview",
            primaryLabel: "IDE",
            secondaryLabel: "Preview",
            defaultRatio: 54,
          }
        : companion
          ? {
              split: true,
              primary: "preview",
              secondary: companion,
              primaryLabel: "Preview",
              secondaryLabel: paneLabel(companion, input.space, input.ticketLabel),
              defaultRatio: 54,
            }
          : {
              split: false,
              primary: "preview",
              secondary: null,
              primaryLabel: "Preview",
              secondaryLabel: "",
              defaultRatio: 54,
            };
    return maybeSwap(base, input.panesSwapped);
  }
  if (input.space === "ticket") {
    if (input.ticketArtifactMode === "none") {
      const companion = validSecondaryPane(input.secondaryPane, "chat", input.space);
      base = companion
        ? {
            split: true,
            primary: "chat",
            secondary: companion,
            primaryLabel: "Ticket chat",
            secondaryLabel: paneLabel(companion, input.space, input.ticketLabel),
            defaultRatio: 44,
          }
        : {
            split: false,
            primary: "chat",
            secondary: null,
            primaryLabel: "Ticket chat",
            secondaryLabel: "",
            defaultRatio: 50,
          };
      return maybeSwap(base, input.panesSwapped);
    }
    if (input.ticketArtifactMode === "split-ide-preview") {
      base = {
        split: true,
        primary: "ide",
        secondary: "preview",
        primaryLabel: "Branch IDE",
        secondaryLabel: "Branch Preview",
        defaultRatio: 52,
      };
      return maybeSwap(base, input.panesSwapped);
    }
    const primary: SplitPaneSlot =
      input.ticketArtifactMode === "preview"
        ? "preview"
        : input.ticketArtifactMode === "ide"
          ? "ide"
          : "document";
    const primaryLabel = paneLabel(primary, input.space, input.ticketLabel);
    const companion: SplitPaneSlot | null =
      input.ticketChatOpen || input.secondaryPane === "chat"
        ? "chat"
        : validSecondaryPane(input.secondaryPane, primary, input.space);
    if (companion === "chat") {
      base = {
        split: true,
        primary: "chat",
        secondary: primary,
        primaryLabel: paneLabel("chat", input.space, input.ticketLabel),
        secondaryLabel: primaryLabel,
        defaultRatio: 36,
      };
      return maybeSwap(base, input.panesSwapped);
    }
    base = companion
      ? {
          split: true,
          primary,
          secondary: companion,
          primaryLabel,
          secondaryLabel: paneLabel(companion, input.space, input.ticketLabel),
          defaultRatio: 58,
        }
      : {
          split: false,
          primary,
          secondary: null,
          primaryLabel,
          secondaryLabel: "",
          defaultRatio: 58,
        };
    return maybeSwap(base, input.panesSwapped);
  }
  const companion = validSecondaryPane(input.secondaryPane, "document", input.space);
  if (companion === "chat") {
    base = {
      split: true,
      primary: "chat",
      secondary: "document",
      primaryLabel: paneLabel("chat", input.space, input.ticketLabel),
      secondaryLabel: paneLabel("document", input.space, input.ticketLabel),
      defaultRatio: 34,
    };
    return maybeSwap(base, input.panesSwapped);
  }
  base = companion
    ? {
        split: true,
        primary: "document",
        secondary: companion,
        primaryLabel: paneLabel("document", input.space, input.ticketLabel),
        secondaryLabel: paneLabel(companion, input.space, input.ticketLabel),
        defaultRatio: 56,
      }
    : {
        split: false,
        primary: "document",
        secondary: null,
        primaryLabel: paneLabel("document", input.space, input.ticketLabel),
        secondaryLabel: "",
        defaultRatio: 50,
      };
  return maybeSwap(base, input.panesSwapped);
}

export const MIN_SPLIT_PANE_PX = 320;
export const SPLIT_DIVIDER_PX = 10;

export type SplitDropSide = "left" | "right";

export interface SplitDropPlan {
  readonly companion: SplitPaneSlot | null;
  readonly desiredLeft: SplitPaneSlot;
  readonly desiredRight: SplitPaneSlot | null;
}

/**
 * Deterministically plans a Drop Left / Drop Right placement:
 * - Solo window: keeps the current window on the opposite side and places the dropped item on `side`.
 * - 2-pane split: replaces the exact side where the user dropped, keeping the opposite side intact
 *   (or swaps the two panes cleanly when dropping an already-open slot onto the other side).
 */
export function planSplitDrop(
  layout: SplitLayout,
  droppedSlot: SplitPaneSlot,
  side: SplitDropSide,
): SplitDropPlan {
  if (!layout.split) {
    const existing = layout.primary;
    if (!existing || existing === droppedSlot) {
      return { companion: null, desiredLeft: droppedSlot, desiredRight: null };
    }
    return side === "left"
      ? { companion: existing, desiredLeft: droppedSlot, desiredRight: existing }
      : { companion: existing, desiredLeft: existing, desiredRight: droppedSlot };
  }
  const left = layout.primary;
  const right = layout.secondary;
  if (side === "left") {
    const keep =
      right && right !== droppedSlot ? right : left && left !== droppedSlot ? left : null;
    return {
      companion: keep,
      desiredLeft: droppedSlot,
      desiredRight: keep,
    };
  }
  const keep = left && left !== droppedSlot ? left : right && right !== droppedSlot ? right : null;
  return {
    companion: keep,
    desiredLeft: keep ?? droppedSlot,
    desiredRight: keep ? droppedSlot : null,
  };
}

export function shouldSwapForLeftSlot(
  unswappedLayout: SplitLayout,
  desiredLeft: SplitPaneSlot,
): boolean {
  return (
    unswappedLayout.split &&
    unswappedLayout.primary !== desiredLeft &&
    unswappedLayout.secondary === desiredLeft
  );
}

export function clampSplitRatio(
  requestedPercent: number,
  containerWidthPx: number,
  minPanePx = MIN_SPLIT_PANE_PX,
  dividerPx = SPLIT_DIVIDER_PX,
): number {
  const usable = Math.max(1, containerWidthPx - dividerPx);
  if (usable <= minPanePx * 2) return 50;
  const minPercent = (minPanePx / usable) * 100;
  const maxPercent = 100 - minPercent;
  return Math.max(minPercent, Math.min(maxPercent, Math.round(requestedPercent * 10) / 10));
}

export type TicketNarrativeStage = "Planning" | "Implementation" | "Review & revisions";

export function resolveTicketNarrativeStage(input: {
  ticket: Ticket | undefined;
  change: Change | undefined;
  delivery: DeliveryView | undefined;
}): TicketNarrativeStage {
  if (!input.change) return "Planning";
  if (
    input.ticket?.state === "done" ||
    input.delivery?.reviewState === "passed" ||
    input.delivery?.reviewState === "failed" ||
    input.delivery?.verificationState === "passed" ||
    input.change.verificationState === "passed" ||
    input.change.state === "delivered" ||
    input.change.state === "delivering"
  )
    return "Review & revisions";
  return "Implementation";
}

export function resolveTimelineItemChapter(
  item: {
    kind: "conversation" | "change-agent" | "activity-group";
    entry?: {
      mode: "investigate" | "plan" | "build";
      kind: string;
      payload?: Record<string, unknown>;
    };
  },
  seenImplementation: boolean,
): TicketNarrativeStage {
  if (item.kind === "change-agent" || item.kind === "activity-group") return "Implementation";
  const entry = item.entry;
  if (!entry) return "Planning";
  if (entry.mode === "build") return "Implementation";
  if (seenImplementation) return "Review & revisions";
  return "Planning";
}
