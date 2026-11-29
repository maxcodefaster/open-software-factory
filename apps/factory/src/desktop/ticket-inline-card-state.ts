import { ticketBoardStatus } from "#interface-domain/ticket-board";
import type { RequirementContent } from "#requirement-domain/content";
import type { Change, Ticket } from "../change/contracts";
import type { DeliveryView } from "../delivery/contracts";
import { isActiveTurnState } from "../tickets/client";
import type { TicketDetail } from "./contracts";

export type TicketCardStage = "plan" | "build" | "review" | "delivered";

export const TICKET_CARD_STAGES: ReadonlyArray<{
  readonly id: TicketCardStage;
  readonly label: string;
}> = [
  { id: "plan", label: "Plan" },
  { id: "build", label: "Build" },
  { id: "review", label: "Review" },
  { id: "delivered", label: "Delivered" },
];

export function resolveTicketCardStage(input: {
  ticket: Ticket | undefined;
  change: Change | undefined;
  delivery: DeliveryView | undefined;
}): TicketCardStage {
  if (input.ticket?.state === "done" || input.change?.state === "delivered") return "delivered";
  if (!input.change) return "plan";
  if (
    input.delivery?.reviewState === "passed" ||
    input.delivery?.reviewState === "failed" ||
    input.delivery?.reviewState === "incomplete" ||
    input.delivery?.reviewState === "stopped" ||
    input.delivery?.verificationState === "succeeded" ||
    input.change.verificationState === "passed" ||
    input.change.state === "delivering" ||
    input.change.implementationState === "committed"
  ) {
    return "review";
  }
  return "build";
}

export function ticketCardStageLabel(stage: TicketCardStage): string {
  switch (stage) {
    case "plan":
      return "Plan";
    case "build":
      return "Build";
    case "review":
      return "Review";
    case "delivered":
      return "Delivered";
  }
}

export interface TicketCardPrimaryAction {
  readonly id: "implement" | "deliver" | "retry-review";
  readonly label: string;
  readonly disabled: boolean;
  readonly title?: string | undefined;
}

export function resolveTicketCardPrimaryAction(input: {
  ticket: Ticket | undefined;
  detail: TicketDetail | undefined;
  latestRevisionID: string | undefined;
  change: Change | undefined;
  delivery: DeliveryView | undefined;
  canDevelop: boolean;
  pending: boolean;
  assistantPending: boolean;
  buildInProgress: boolean;
  codingPause: boolean;
  modelRelayConfigured: boolean;
}): TicketCardPrimaryAction | undefined {
  const { ticket, detail, change, delivery } = input;
  if (!ticket || ticket.trashedAt || ticket.convertedToEpicId) return undefined;

  const implementationBusy =
    input.buildInProgress ||
    isActiveTurnState(change?.buildTurnState) ||
    ["starting", "working"].includes(change?.implementationState ?? "");

  const canDeliver =
    input.canDevelop &&
    change?.state === "active" &&
    change.implementationState === "committed" &&
    !implementationBusy &&
    delivery?.verificationState === "succeeded" &&
    delivery?.reviewState === "passed" &&
    !(delivery?.openReviewThreads ?? 0) &&
    !delivery.approvedAt;

  if (canDeliver) {
    return {
      id: "deliver",
      label: "Deliver",
      disabled: input.pending,
    };
  }

  const canRetryReview =
    (change?.state === "active" ||
      (["starting", "failed"].includes(change?.state ?? "") &&
        ["stopped", "failed"].includes(change?.runtimeState ?? ""))) &&
    !implementationBusy &&
    !input.codingPause &&
    ["incomplete", "failed", "stopped"].includes(delivery?.reviewState ?? "");

  if (canRetryReview) {
    return {
      id: "retry-review",
      label: "Retry review",
      disabled: input.pending,
    };
  }

  const canImplement =
    ticket.state === "ready" &&
    Boolean(input.latestRevisionID) &&
    !change &&
    detail?.implementationOrder?.state !== "waiting";

  if (canImplement) {
    let disabledReason: string | undefined;
    if (input.pending) disabledReason = "Finishing the current Ticket action.";
    else if (input.assistantPending) disabledReason = "Wait for Planning to finish.";
    else if (detail?.technicalDesignPresent && !input.canDevelop)
      disabledReason = "A developer must review and approve the technical design.";
    else if (!input.modelRelayConfigured)
      disabledReason = "Connect a Coding model in Settings first.";
    return {
      id: "implement",
      label: "Implement",
      disabled: Boolean(disabledReason),
      title: disabledReason,
    };
  }

  return undefined;
}

export function resolveTicketCardChecksSummary(input: {
  ticket: Ticket | undefined;
  change: Change | undefined;
  delivery: DeliveryView | undefined;
  buildInProgress: boolean;
}): string | undefined {
  const { ticket, change, delivery } = input;
  if (!ticket) return undefined;
  if (!change) {
    return ticketBoardStatus({
      ticketState: ticket.state,
    });
  }
  if (change.state === "delivered" || ticket.state === "done") return "Delivered";
  const parts: string[] = [];
  if (delivery?.verificationState === "succeeded" || change.verificationState === "passed") {
    parts.push("Checks passed");
  } else if (delivery?.verificationState === "failed" || change.verificationState === "failed") {
    parts.push("Checks failed");
  } else if (delivery?.verificationState === "running") {
    parts.push("Checks running…");
  }
  if (delivery?.reviewState === "passed") parts.push("Review passed");
  else if (delivery?.reviewState === "incomplete") parts.push("Review incomplete");
  else if (delivery?.reviewState === "failed" || delivery?.reviewState === "stopped")
    parts.push("Review needs retry");
  else if (delivery?.reviewState === "running") parts.push("Review running…");
  if ((delivery?.openReviewThreads ?? 0) > 0) {
    const count = delivery?.openReviewThreads ?? 0;
    parts.push(`${count} open ${count === 1 ? "thread" : "threads"}`);
  }
  if (parts.length > 0) return parts.join(" · ");
  return ticketBoardStatus({
    ticketState: ticket.state,
    changeState: change.state,
    verificationState: change.verificationState,
    buildTurnState: input.buildInProgress ? "running" : change.buildTurnState,
    buildTurnPurpose: change.buildTurnPurpose,
    implementationState: change.implementationState,
  });
}

export function summarizeTicketCopy(
  requirement: RequirementContent | undefined,
  ticket: Ticket | undefined,
): string {
  const raw = requirement?.summary?.trim() || ticket?.description?.trim() || "";
  if (!raw) return "";
  return raw
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}
