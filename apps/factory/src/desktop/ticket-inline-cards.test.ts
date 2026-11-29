import { describe, expect, test } from "bun:test";
import type { Change, Ticket } from "../change/contracts";
import type { DeliveryView } from "../delivery/contracts";
import {
  resolveTicketCardChecksSummary,
  resolveTicketCardPrimaryAction,
  resolveTicketCardStage,
} from "./ticket-inline-card-state";

const baseTicket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: "01994a7d-0000-7000-8000-000000000101",
  projectId: "proj-1",
  epicId: null,
  title: "Ship calm cards",
  description: "Render crisp inline Ticket cards inside chat.",
  state: "ready",
  version: 1,
  trashedAt: null,
  convertedToEpicId: null,
  ...overrides,
});

const baseChange = (overrides: Partial<Change> = {}): Change => ({
  id: "chg-1",
  projectId: "proj-1",
  ticketId: "01994a7d-0000-7000-8000-000000000101",
  branchName: "tck-101",
  baseSha: "abc123",
  state: "active",
  branchState: "ready",
  implementationState: "working",
  ...overrides,
});

const baseDelivery = (overrides: Partial<DeliveryView> = {}): DeliveryView => ({
  verificationState: "succeeded",
  reviewState: "passed",
  openReviewThreads: 0,
  approvedAt: undefined,
  ...overrides,
});

describe("ticket-inline-cards", () => {
  test("resolves A -> B -> C -> D stage across Plan, Build, Review and Delivered", () => {
    expect(
      resolveTicketCardStage({ ticket: baseTicket(), change: undefined, delivery: undefined }),
    ).toBe("plan");
    expect(
      resolveTicketCardStage({
        ticket: baseTicket({ state: "in-progress" }),
        change: baseChange({ implementationState: "working" }),
        delivery: undefined,
      }),
    ).toBe("build");
    expect(
      resolveTicketCardStage({
        ticket: baseTicket({ state: "in-progress" }),
        change: baseChange({ implementationState: "committed", verificationState: "passed" }),
        delivery: baseDelivery(),
      }),
    ).toBe("review");
    expect(
      resolveTicketCardStage({
        ticket: baseTicket({ state: "done" }),
        change: baseChange({ state: "delivered", implementationState: "committed" }),
        delivery: baseDelivery({ approvedAt: "2026-10-26T12:00:00Z" }),
      }),
    ).toBe("delivered");
  });

  test("selects exactly ONE primary action: Implement when ready, Deliver when QA passed, Retry review when incomplete", () => {
    const implement = resolveTicketCardPrimaryAction({
      ticket: baseTicket({ state: "ready" }),
      detail: undefined,
      latestRevisionID: "rev-1",
      change: undefined,
      delivery: undefined,
      canDevelop: true,
      pending: false,
      assistantPending: false,
      buildInProgress: false,
      codingPause: false,
      modelRelayConfigured: true,
    });
    expect(implement).toEqual({
      id: "implement",
      label: "Implement",
      disabled: false,
      title: undefined,
    });

    const deliver = resolveTicketCardPrimaryAction({
      ticket: baseTicket({ state: "in-progress" }),
      detail: undefined,
      latestRevisionID: "rev-1",
      change: baseChange({ implementationState: "committed", verificationState: "passed" }),
      delivery: baseDelivery({ verificationState: "succeeded", reviewState: "passed" }),
      canDevelop: true,
      pending: false,
      assistantPending: false,
      buildInProgress: false,
      codingPause: false,
      modelRelayConfigured: true,
    });
    expect(deliver).toEqual({ id: "deliver", label: "Deliver", disabled: false });

    const retryReview = resolveTicketCardPrimaryAction({
      ticket: baseTicket({ state: "in-progress" }),
      detail: undefined,
      latestRevisionID: "rev-1",
      change: baseChange({ implementationState: "committed" }),
      delivery: baseDelivery({ reviewState: "incomplete" }),
      canDevelop: true,
      pending: false,
      assistantPending: false,
      buildInProgress: false,
      codingPause: false,
      modelRelayConfigured: true,
    });
    expect(retryReview).toEqual({ id: "retry-review", label: "Retry review", disabled: false });
  });

  test("formats concise checks and review status line", () => {
    expect(
      resolveTicketCardChecksSummary({
        ticket: baseTicket({ state: "in-progress" }),
        change: baseChange({ implementationState: "committed", verificationState: "passed" }),
        delivery: baseDelivery({ verificationState: "succeeded", reviewState: "passed" }),
        buildInProgress: false,
      }),
    ).toBe("Checks passed · Review passed");

    expect(
      resolveTicketCardChecksSummary({
        ticket: baseTicket({ state: "in-progress" }),
        change: baseChange({ implementationState: "committed" }),
        delivery: baseDelivery({ verificationState: "succeeded", reviewState: "incomplete" }),
        buildInProgress: false,
      }),
    ).toBe("Checks passed · Review incomplete");
  });
});
