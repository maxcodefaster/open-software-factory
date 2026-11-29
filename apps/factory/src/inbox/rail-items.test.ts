import { describe, expect, test } from "bun:test";
import type { Change, Ticket } from "../change/contracts";
import type { InboxItem } from "./contracts";
import { deriveRailInboxModel } from "./rail-items";

const inboxItem = (id: string, overrides: Partial<InboxItem> = {}): InboxItem => ({
  id,
  eventId: `evt-${id}`,
  projectId: "proj-1",
  projectName: "Alpha",
  ticketId: `tck-${id}`,
  ticketTitle: `Ticket ${id}`,
  title: "Answer the Agent",
  preview: "Needs your input",
  createdAt: "2026-10-26T12:00:00Z",
  needsAction: true,
  unread: true,
  archived: false,
  updates: 1,
  target: "conversation",
  targetId: null,
  contextId: null,
  ...overrides,
});

const ticket = (id: string, overrides: Partial<Ticket> = {}): Ticket => ({
  id,
  projectId: "proj-1",
  epicId: null,
  title: `Ticket ${id}`,
  description: "",
  state: "ready",
  version: 1,
  trashedAt: null,
  convertedToEpicId: null,
  ...overrides,
});

describe("deriveRailInboxModel", () => {
  test("filters non-chat inputs alerts out of Zone 2 and routes them to Settings alert count", () => {
    const items = [
      inboxItem("q1", { target: "conversation", needsAction: true }),
      inboxItem("inp1", {
        target: "inputs",
        ticketId: null,
        ticketTitle: "Webhook alert",
        title: "Monitoring input",
        needsAction: true,
      }),
      inboxItem("inp2", {
        target: "inputs",
        ticketId: null,
        ticketTitle: "Delivery alert",
        title: "Monitoring input",
        needsAction: false,
        unread: true,
      }),
      inboxItem("inp3", {
        target: "inputs",
        ticketId: null,
        needsAction: false,
        unread: false,
        archived: true,
      }),
      inboxItem("act1", { target: "review", needsAction: false, unread: true }),
    ];

    const model = deriveRailInboxModel({
      inboxItems: items,
      projectFilter: "all",
      selectedProjectID: "proj-1",
      selectedProjectName: "Alpha",
      tickets: [],
      changes: [],
      projectConversations: [],
      boardStatus: () => "Ready",
    });

    expect(model.settingsAlertCount).toBe(2);
    expect(model.needsYouTotalCount).toBe(1);
    expect(model.needsYou.map((row) => row.id)).toEqual(["q1"]);
    expect(model.recent.map((row) => row.id)).toEqual(["act1"]);
  });

  test("respects All vs Project filter while keeping global needsYouTotalCount accurate", () => {
    const items = [
      inboxItem("a", { projectId: "proj-1", projectName: "Alpha", needsAction: true }),
      inboxItem("b", { projectId: "proj-2", projectName: "Beta", needsAction: true }),
    ];

    const projectOnly = deriveRailInboxModel({
      inboxItems: items,
      projectFilter: "project",
      selectedProjectID: "proj-1",
      selectedProjectName: "Alpha",
      tickets: [],
      changes: [],
      projectConversations: [],
      boardStatus: () => "Ready",
    });

    expect(projectOnly.needsYouTotalCount).toBe(2);
    expect(projectOnly.needsYou.map((row) => row.id)).toEqual(["a"]);
    expect(projectOnly.needsYou[0]?.subtitle).toBe("Answer the Agent");
  });

  test("deduplicates recent Tickets against Needs You and Inbox activity, prioritizing active builds", () => {
    const items = [
      inboxItem("req", { ticketId: "t1", ticketTitle: "T1", needsAction: true }),
      inboxItem("act", { ticketId: "t2", ticketTitle: "T2", needsAction: false, unread: false }),
    ];
    const tickets = [
      ticket("t1", { title: "T1", state: "in-progress" }),
      ticket("t2", { title: "T2", state: "in-progress" }),
      ticket("t3", { title: "Ready work", state: "ready", version: 5 }),
      ticket("t4", { title: "Active build", state: "in-progress", version: 3 }),
    ];
    const changes: Change[] = [
      {
        id: "chg-4",
        projectId: "proj-1",
        ticketId: "t4",
        branchName: "tck-4",
        baseSha: "abc",
        state: "active",
        branchState: "ready",
      },
    ];

    const model = deriveRailInboxModel({
      inboxItems: items,
      projectFilter: "project",
      selectedProjectID: "proj-1",
      selectedProjectName: "Alpha",
      tickets,
      changes,
      projectConversations: [{ id: "c1", title: "Architecture Q&A", original: false, ordinal: 2 }],
      boardStatus: (item) => (item.state === "in-progress" ? "Implementation" : "Requirements"),
    });

    expect(model.needsYou.map((r) => r.highlightKey)).toEqual(["ticket:t1"]);
    expect(model.recent.map((r) => r.highlightKey)).toEqual([
      "ticket:t2",
      "ticket:t4",
      "ticket:t3",
      "chat:c1",
    ]);
    expect(model.recent[1]?.statusTone).toBe("working");
    expect(model.recent[1]?.badge).toBe("Building");
    expect(model.recent[2]?.badge).toBe("Ready");
    expect(model.recent[3]?.badge).toBe("");
  });
});
