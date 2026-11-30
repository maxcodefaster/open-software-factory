import { describe, expect, test } from "bun:test";
import {
  clampSplitRatio,
  planSplitDrop,
  resolveDesktopSpace,
  resolveRailHighlight,
  resolveSplitLayout,
  resolveTicketNarrativeStage,
  resolveTimelineItemChapter,
  shouldSwapForLeftSlot,
} from "./desktop-space-state";

describe("desktop-space-state", () => {
  test("maps workspace visibility and tabs to the 6 core spaces", () => {
    expect(resolveDesktopSpace(false, undefined)).toBe("board");
    expect(resolveDesktopSpace(false, { id: "knowledge", view: "knowledge", label: "Wiki" })).toBe(
      "board",
    );
    expect(resolveDesktopSpace(true, { id: "knowledge", view: "knowledge", label: "Wiki" })).toBe(
      "wiki",
    );
    expect(
      resolveDesktopSpace(true, { id: "preview:staging:p1", view: "preview", label: "Live App" }),
    ).toBe("live-app");
    expect(resolveDesktopSpace(true, { id: "ide:personal:p1", view: "ide", label: "My IDE" })).toBe(
      "my-ide",
    );
    expect(
      resolveDesktopSpace(true, {
        id: "ide:change:c1",
        view: "ide",
        label: "IDE · Branch",
        changeID: "c1",
        ticketID: "t1",
      }),
    ).toBe("my-ide");
    expect(
      resolveDesktopSpace(true, {
        id: "preview:app:a1:web",
        view: "preview",
        label: "Preview · Branch",
        attemptID: "a1",
        appChannel: "web",
        changeID: "c1",
        ticketID: "t1",
      }),
    ).toBe("live-app");
    expect(resolveDesktopSpace(true, { id: "chat:p1", view: "chat", label: "Chat" })).toBe("chat");
    expect(
      resolveDesktopSpace(true, { id: "ticket:t1", view: "ticket", label: "T1", ticketID: "t1" }),
    ).toBe("ticket");
    expect(
      resolveDesktopSpace(true, { id: "settings:p1", view: "settings", label: "Settings" }),
    ).toBe("settings");
  });

  test("enforces the Strict 1-Highlight Rule across all 3 rail zones", () => {
    expect(
      resolveRailHighlight({
        space: "board",
        selectedTicketID: "t1",
        activeChatContextID: "c1",
      }),
    ).toBe("tile:board");
    expect(
      resolveRailHighlight({
        space: "wiki",
        selectedTicketID: "t1",
        activeChatContextID: "c1",
      }),
    ).toBe("tile:wiki");
    expect(
      resolveRailHighlight({
        space: "live-app",
        selectedTicketID: "t1",
        activeChatContextID: "c1",
      }),
    ).toBe("tile:live-app");
    expect(
      resolveRailHighlight({
        space: "my-ide",
        selectedTicketID: "t1",
        activeChatContextID: "c1",
      }),
    ).toBe("tile:my-ide");
    expect(
      resolveRailHighlight({
        space: "ticket",
        selectedTicketID: "t1",
        activeChatContextID: "c1",
      }),
    ).toBe("ticket:t1");
    expect(
      resolveRailHighlight({
        space: "chat",
        selectedTicketID: "t1",
        activeChatContextID: "c1",
      }),
    ).toBe("chat:c1");
    expect(
      resolveRailHighlight({
        space: "settings",
        selectedTicketID: "t1",
        activeChatContextID: "c1",
      }),
    ).toBe("footer:settings");
  });

  test("resolves 1-or-2-pane tiled split layouts cleanly without 3-pane clutter", () => {
    expect(
      resolveSplitLayout({
        space: "my-ide",
        runtimeSplit: "ide-preview",
        ticketArtifactMode: "document",
        ticketChatOpen: false,
      }),
    ).toMatchObject({ split: true, primary: "ide", secondary: "preview" });

    expect(
      resolveSplitLayout({
        space: "ticket",
        runtimeSplit: "none",
        ticketArtifactMode: "none",
        ticketChatOpen: true,
      }),
    ).toMatchObject({ split: false, primary: "chat", secondary: null });

    expect(
      resolveSplitLayout({
        space: "ticket",
        runtimeSplit: "none",
        ticketArtifactMode: "document",
        ticketChatOpen: true,
      }),
    ).toMatchObject({ split: true, primary: "chat", secondary: "document" });

    expect(
      resolveSplitLayout({
        space: "ticket",
        runtimeSplit: "none",
        ticketArtifactMode: "preview",
        ticketChatOpen: true,
      }),
    ).toMatchObject({ split: true, primary: "chat", secondary: "preview" });

    expect(
      resolveSplitLayout({
        space: "ticket",
        runtimeSplit: "none",
        ticketArtifactMode: "split-ide-preview",
        ticketChatOpen: true,
      }),
    ).toMatchObject({ split: true, primary: "ide", secondary: "preview" });

    expect(
      resolveSplitLayout({
        space: "ticket",
        runtimeSplit: "none",
        ticketArtifactMode: "document",
        ticketChatOpen: false,
      }),
    ).toMatchObject({ split: false, primary: "document", secondary: null });

    // Swapping while Chat is open honors left/right drop placement consistently.
    expect(
      resolveSplitLayout({
        space: "wiki",
        runtimeSplit: "none",
        ticketArtifactMode: "document",
        ticketChatOpen: false,
        secondaryPane: "chat",
        panesSwapped: true,
      }),
    ).toMatchObject({ split: true, primary: "document", secondary: "chat" });
  });

  test("never assigns empty document slots or duplicate panes across any space or swap", () => {
    for (const space of ["board", "chat", "my-ide", "live-app"] as const) {
      expect(
        resolveSplitLayout({
          space,
          runtimeSplit: "none",
          ticketArtifactMode: "document",
          ticketChatOpen: false,
          secondaryPane: "document",
        }),
      ).toMatchObject({ split: false, secondary: null });
    }

    expect(
      resolveSplitLayout({
        space: "board",
        runtimeSplit: "none",
        ticketArtifactMode: "document",
        ticketChatOpen: false,
        secondaryPane: "board",
      }),
    ).toMatchObject({ split: false, primary: "board", secondary: null });

    expect(
      resolveSplitLayout({
        space: "board",
        runtimeSplit: "none",
        ticketArtifactMode: "document",
        ticketChatOpen: false,
        secondaryPane: "chat",
        panesSwapped: true,
      }),
    ).toMatchObject({
      split: true,
      primary: "board",
      secondary: "chat",
      primaryLabel: "Home",
      secondaryLabel: "Assistant",
    });

    expect(
      resolveSplitLayout({
        space: "ticket",
        runtimeSplit: "none",
        ticketArtifactMode: "document",
        ticketChatOpen: false,
        secondaryPane: "ide",
        panesSwapped: true,
        ticketLabel: "TCK-123456",
      }),
    ).toMatchObject({
      split: true,
      primary: "ide",
      secondary: "document",
      primaryLabel: "Branch IDE",
      secondaryLabel: "TCK-123456",
    });
  });

  test("clamps split ratios to preserve 320px minimum pane widths", () => {
    expect(clampSplitRatio(10, 1010, 320, 10)).toBeCloseTo(32, 1);
    expect(clampSplitRatio(90, 1010, 320, 10)).toBeCloseTo(68, 1);
    expect(clampSplitRatio(55, 1010, 320, 10)).toBe(55);
    expect(clampSplitRatio(20, 600, 320, 10)).toBe(50);
  });

  test("resolves Ticket Narrative Timeline stage accurately", () => {
    expect(
      resolveTicketNarrativeStage({ ticket: undefined, change: undefined, delivery: undefined }),
    ).toBe("Planning");
    expect(
      resolveTicketNarrativeStage({
        ticket: {
          id: "t1",
          projectId: "p1",
          epicId: null,
          title: "T1",
          description: "",
          state: "in-progress",
          version: 1,
          trashedAt: null,
          convertedToEpicId: null,
        },
        change: {
          id: "c1",
          projectId: "p1",
          ticketId: "t1",
          branchName: "b1",
          baseSha: "a",
          state: "active",
          branchState: "ready",
        },
        delivery: undefined,
      }),
    ).toBe("Implementation");
    expect(
      resolveTicketNarrativeStage({
        ticket: {
          id: "t1",
          projectId: "p1",
          epicId: null,
          title: "T1",
          description: "",
          state: "in-progress",
          version: 1,
          trashedAt: null,
          convertedToEpicId: null,
        },
        change: {
          id: "c1",
          projectId: "p1",
          ticketId: "t1",
          branchName: "b1",
          baseSha: "a",
          state: "active",
          branchState: "ready",
          verificationState: "passed",
        },
        delivery: undefined,
      }),
    ).toBe("Review & revisions");
  });

  test("resolves narrative chapter dividers across Planning -> Implementation -> Review & revisions", () => {
    expect(
      resolveTimelineItemChapter(
        { kind: "conversation", entry: { mode: "plan", kind: "question" } },
        false,
      ),
    ).toBe("Planning");
    expect(resolveTimelineItemChapter({ kind: "change-agent" }, false)).toBe("Implementation");
    expect(resolveTimelineItemChapter({ kind: "activity-group" }, true)).toBe("Implementation");
    expect(
      resolveTimelineItemChapter(
        { kind: "conversation", entry: { mode: "investigate", kind: "user-message" } },
        true,
      ),
    ).toBe("Review & revisions");
  });

  test("plans Drop Left / Drop Right deterministically for solo and 2-pane splits", () => {
    const soloBoard = resolveSplitLayout({
      space: "board",
      runtimeSplit: "none",
      ticketArtifactMode: "none",
      ticketChatOpen: false,
    });
    expect(planSplitDrop(soloBoard, "document", "left")).toEqual({
      companion: "board",
      desiredLeft: "document",
      desiredRight: "board",
    });
    expect(planSplitDrop(soloBoard, "document", "right")).toEqual({
      companion: "board",
      desiredLeft: "board",
      desiredRight: "document",
    });

    // 2-pane split [Chat (left) | Board (right)]: dropping Wiki on Left replaces Chat, keeping Board on Right.
    const chatBoard = resolveSplitLayout({
      space: "board",
      runtimeSplit: "none",
      ticketArtifactMode: "none",
      ticketChatOpen: false,
      secondaryPane: "chat",
    });
    expect(planSplitDrop(chatBoard, "document", "left")).toEqual({
      companion: "board",
      desiredLeft: "document",
      desiredRight: "board",
    });
    // Dropping Wiki on Right replaces Board, keeping Chat on Left.
    expect(planSplitDrop(chatBoard, "document", "right")).toEqual({
      companion: "chat",
      desiredLeft: "chat",
      desiredRight: "document",
    });
    // Dropping already-open Chat onto Right swaps cleanly to [Board | Chat].
    expect(planSplitDrop(chatBoard, "chat", "right")).toEqual({
      companion: "board",
      desiredLeft: "board",
      desiredRight: "chat",
    });

    const unswappedWikiBoard = resolveSplitLayout({
      space: "wiki",
      runtimeSplit: "none",
      ticketArtifactMode: "none",
      ticketChatOpen: false,
      secondaryPane: "board",
      panesSwapped: false,
    });
    expect(shouldSwapForLeftSlot(unswappedWikiBoard, "document")).toBe(false);
    expect(shouldSwapForLeftSlot(unswappedWikiBoard, "board")).toBe(true);
  });
});
