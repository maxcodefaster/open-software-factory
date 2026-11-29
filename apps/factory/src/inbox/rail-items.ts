import type { Change, Ticket } from "../change/contracts";
import type { IconName } from "../icon";
import type { InboxItem } from "./contracts";

export type RailProjectFilter = "all" | "project";

export type RailInboxRow = {
  id: string;
  highlightKey: string;
  icon: IconName;
  title: string;
  subtitle: string;
  badge: string;
  unread: boolean;
  needsAction: true;
  item: InboxItem;
};

export type RailRecentRow =
  | {
      kind: "inbox-activity";
      id: string;
      highlightKey: string;
      icon: IconName;
      title: string;
      subtitle: string;
      badge: string;
      unread: boolean;
      statusTone: "idle" | "working" | "review";
      item: InboxItem;
    }
  | {
      kind: "ticket";
      id: string;
      highlightKey: string;
      icon: IconName;
      title: string;
      subtitle: string;
      badge: string;
      unread: false;
      statusTone: "idle" | "working" | "review";
      ticketId: string;
      projectId: string;
    }
  | {
      kind: "chat";
      id: string;
      highlightKey: string;
      icon: IconName;
      title: string;
      subtitle: string;
      badge: string;
      unread: false;
      statusTone: "idle";
      contextId: string;
      projectId: string;
    };

export type RailProjectConversationSummary = {
  id: string;
  title: string;
  original: boolean;
  ordinal: number;
};

export type RailInboxModel = {
  settingsAlertCount: number;
  settingsAlerts: InboxItem[];
  needsYouTotalCount: number;
  needsYou: RailInboxRow[];
  recent: RailRecentRow[];
};

function inboxIconFor(item: InboxItem): IconName {
  if (item.target === "conversation") return "agent";
  if (item.target === "review") return "comment";
  if (item.target === "coding") return "ide";
  return "ticket";
}

function inboxHighlightKey(item: InboxItem): string {
  if (item.ticketId) return `ticket:${item.ticketId}`;
  return `chat:${item.contextId ?? "original"}`;
}

function inboxBadgeFor(item: InboxItem): string {
  if (item.target === "review") return "Review";
  if (item.target === "coding") return "Building";
  if (item.needsAction) return "Reply";
  return "Chat";
}

function ticketBadgeFor(ticket: Ticket, change: Change | undefined): string {
  if (ticket.state === "done" || change?.state === "delivered") return "Done";
  if (change?.verificationState === "passed" || change?.state === "delivering") return "Review";
  if (
    (change &&
      ["starting", "active"].includes(change.state) &&
      change.buildTurnState !== "completed") ||
    ticket.state === "in-progress"
  ) {
    return "Building";
  }
  if (ticket.state === "ready") return "Ready";
  return "Plan";
}

function ticketStatusTone(
  ticket: Ticket,
  change: Change | undefined,
): "idle" | "working" | "review" {
  if (change?.verificationState === "passed" || change?.state === "delivering") return "review";
  if (
    change &&
    ["starting", "active"].includes(change.state) &&
    change.buildTurnState !== "completed"
  )
    return "working";
  if (ticket.state === "in-progress") return "working";
  return "idle";
}

function ticketSortRank(ticket: Ticket, change: Change | undefined): number {
  if (change && ["starting", "active", "delivering"].includes(change.state)) return 0;
  if (ticket.state === "in-progress") return 1;
  if (change?.verificationState === "passed") return 2;
  if (ticket.state === "ready") return 3;
  return 4;
}

export function isSettingsInputAlert(item: InboxItem): boolean {
  return item.target === "inputs";
}

export function deriveRailInboxModel(input: {
  inboxItems: readonly InboxItem[];
  projectFilter: RailProjectFilter;
  selectedProjectID: string | undefined;
  selectedProjectName: string | undefined;
  tickets: readonly Ticket[];
  changes: readonly Change[];
  projectConversations: readonly RailProjectConversationSummary[];
  boardStatus: (ticket: Ticket) => string;
  maxRecentTickets?: number;
}): RailInboxModel {
  const settingsAlerts = input.inboxItems.filter(
    (item) => isSettingsInputAlert(item) && (item.needsAction || (item.unread && !item.archived)),
  );
  const conversationalItems = input.inboxItems.filter((item) => !isSettingsInputAlert(item));
  const needsYouAll = conversationalItems.filter((item) => item.needsAction);
  const matchesFilter = (projectId: string) =>
    input.projectFilter === "all" ||
    !input.selectedProjectID ||
    projectId === input.selectedProjectID;

  const showProjectInSubtitle = input.projectFilter === "all";
  const needsYou: RailInboxRow[] = needsYouAll
    .filter((item) => matchesFilter(item.projectId))
    .map((item) => ({
      id: item.id,
      highlightKey: inboxHighlightKey(item),
      icon: inboxIconFor(item),
      title: item.ticketTitle || item.title,
      subtitle: showProjectInSubtitle ? `${item.title} · ${item.projectName}` : item.title,
      badge: inboxBadgeFor(item),
      unread: item.unread,
      needsAction: true,
      item,
    }));

  const seenTicketIDs = new Set<string>(
    needsYou.map((row) => row.item.ticketId).filter((id): id is string => Boolean(id)),
  );
  const seenChatKeys = new Set<string>(
    needsYou
      .filter((row) => !row.item.ticketId)
      .map((row) => `${row.item.projectId}:${row.item.contextId ?? "original"}`),
  );

  const recent: RailRecentRow[] = [];

  for (const item of conversationalItems) {
    if (item.needsAction || item.archived || !matchesFilter(item.projectId)) continue;
    if (item.ticketId) seenTicketIDs.add(item.ticketId);
    else seenChatKeys.add(`${item.projectId}:${item.contextId ?? "original"}`);
    recent.push({
      kind: "inbox-activity",
      id: item.id,
      highlightKey: inboxHighlightKey(item),
      icon: inboxIconFor(item),
      title: item.ticketTitle || item.title,
      subtitle: showProjectInSubtitle ? `${item.title} · ${item.projectName}` : item.title,
      badge: inboxBadgeFor(item),
      unread: item.unread,
      statusTone:
        item.target === "coding" ? "working" : item.target === "review" ? "review" : "idle",
      item,
    });
  }

  const projectID = input.selectedProjectID;
  if (projectID) {
    const changeByTicket = new Map<string, Change>();
    for (const change of input.changes) {
      if (change.projectId === projectID) changeByTicket.set(change.ticketId, change);
    }
    const maxRecentTickets = input.maxRecentTickets ?? 10;
    const candidateTickets = input.tickets
      .filter(
        (ticket) => !ticket.trashedAt && !ticket.convertedToEpicId && !seenTicketIDs.has(ticket.id),
      )
      .sort((a, b) => {
        const rankDiff =
          ticketSortRank(a, changeByTicket.get(a.id)) - ticketSortRank(b, changeByTicket.get(b.id));
        if (rankDiff !== 0) return rankDiff;
        return b.version - a.version;
      })
      .slice(0, maxRecentTickets);

    for (const ticket of candidateTickets) {
      const change = changeByTicket.get(ticket.id);
      const status = input.boardStatus(ticket);
      recent.push({
        kind: "ticket",
        id: `recent-ticket:${ticket.id}`,
        highlightKey: `ticket:${ticket.id}`,
        icon: "ticket",
        title: ticket.title,
        subtitle:
          showProjectInSubtitle && input.selectedProjectName
            ? `${status} · ${input.selectedProjectName}`
            : status,
        badge: ticketBadgeFor(ticket, change),
        unread: false,
        statusTone: ticketStatusTone(ticket, change),
        ticketId: ticket.id,
        projectId: projectID,
      });
    }

    for (const chat of input.projectConversations) {
      const key = `${projectID}:${chat.original ? "original" : chat.id}`;
      if (seenChatKeys.has(key)) continue;
      const label = chat.original
        ? input.selectedProjectName
          ? `${input.selectedProjectName} chat`
          : "Project chat"
        : ["New conversation", "New Coding conversation"].includes(chat.title)
          ? `Chat ${chat.ordinal}`
          : chat.title;
      recent.push({
        kind: "chat",
        id: `recent-chat:${projectID}:${chat.original ? "original" : chat.id}`,
        highlightKey: `chat:${chat.original ? "original" : chat.id}`,
        icon: "agent",
        title: label,
        subtitle:
          showProjectInSubtitle && input.selectedProjectName
            ? `Chat · ${input.selectedProjectName}`
            : "Project chat",
        badge: "",
        unread: false,
        statusTone: "idle",
        contextId: chat.original ? "original" : chat.id,
        projectId: projectID,
      });
    }
  }

  return {
    settingsAlertCount: settingsAlerts.length,
    settingsAlerts,
    needsYouTotalCount: needsYouAll.length,
    needsYou,
    recent,
  };
}
