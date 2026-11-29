import { and, eq, isNull, sql } from "drizzle-orm";
import { type DatabaseTransaction, drizzleTransaction } from "#db/client";
import { change, conversationEntry, ticket, ticketConversation } from "#db/schema";
import { appendConversationEntry } from "./store";

export type WorkerGateKind = "needs-reply" | "ready-for-review" | "blocked" | "delivered";

export interface WorkerBroadcastPayload {
  readonly ticketId: string;
  readonly gate: WorkerGateKind;
  readonly gateKey: string;
  readonly summary: string;
}

function shortTicketRef(ticketID: string): string {
  const clean = ticketID
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 6)
    .toUpperCase();
  return clean ? `TCK-${clean}` : "TCK";
}

function defaultBroadcastBody(
  gate: WorkerGateKind,
  ref: string,
  title: string,
  summary?: string,
): string {
  const detail = summary?.trim();
  if (gate === "needs-reply") {
    return detail
      ? `Need your input on ${ref}: ${detail}`
      : `Need your input on ${ref} (${title}).`;
  }
  if (gate === "ready-for-review") {
    return detail
      ? `${ref} is ready for review — ${detail}`
      : `${ref} (${title}) is ready for review.`;
  }
  if (gate === "blocked") {
    return detail ? `${ref} needs attention: ${detail}` : `${ref} (${title}) hit a blocker.`;
  }
  return detail ? `${ref} delivered — ${detail}` : `${ref} (${title}) was delivered.`;
}

/**
 * Persists an idempotent real Orchestrator broadcast message into the project's
 * main Orchestrator conversation(s) when a Ticket worker hits one of the 4 human gates:
 * `needs-reply`, `ready-for-review`, `blocked`, or `delivered`.
 */
export async function broadcastWorkerGateIn(
  transaction: DatabaseTransaction,
  input: {
    projectId: string;
    ticketId: string;
    gate: WorkerGateKind;
    gateKey: string;
    summary?: string | undefined;
    userId?: string | undefined;
  },
): Promise<void> {
  const db = drizzleTransaction(transaction);
  const [ticketRow] = await db
    .select({ title: ticket.title })
    .from(ticket)
    .where(and(eq(ticket.id, input.ticketId), eq(ticket.projectId, input.projectId)))
    .limit(1);
  const title = ticketRow?.title?.trim() || "Ticket";
  const ref = shortTicketRef(input.ticketId);
  const body = defaultBroadcastBody(input.gate, ref, title, input.summary);

  // Target existing main Orchestrator conversations for this project (prefer specific user if given,
  // otherwise all existing project orchestrator threads so the active user always sees the update).
  const conversations = await db
    .select({ id: ticketConversation.id, mode: ticketConversation.mode })
    .from(ticketConversation)
    .where(
      and(
        eq(ticketConversation.projectId, input.projectId),
        isNull(ticketConversation.ticketId),
        ...(input.userId ? [eq(ticketConversation.createdBy, input.userId)] : []),
      ),
    );

  const payload: WorkerBroadcastPayload = {
    ticketId: input.ticketId,
    gate: input.gate,
    gateKey: input.gateKey,
    summary: input.summary?.trim() || title,
  };

  for (const conv of conversations) {
    const existing = await db
      .select({ id: conversationEntry.id })
      .from(conversationEntry)
      .where(
        and(
          eq(conversationEntry.conversationId, conv.id),
          eq(
            sql<string>`${conversationEntry.payload}->'workerBroadcast'->>'gateKey'`,
            input.gateKey,
          ),
        ),
      )
      .limit(1);
    if (existing.length > 0) continue;

    await appendConversationEntry(transaction, conv.id, {
      kind: "agent-message",
      actor: "project-agent",
      mode: conv.mode,
      body,
      payload: { workerBroadcast: payload },
      citations: [],
      inReplyToEntryId: null,
      requirementRevisionId: null,
    });
  }
}

export async function broadcastWorkerGateForChangeIn(
  transaction: DatabaseTransaction,
  input: {
    changeId: string;
    gate: WorkerGateKind;
    gateKey: string;
    summary?: string | undefined;
  },
): Promise<void> {
  const db = drizzleTransaction(transaction);
  const [row] = await db
    .select({ projectId: change.projectId, ticketId: change.ticketId })
    .from(change)
    .where(eq(change.id, input.changeId))
    .limit(1);
  if (!row) return;
  await broadcastWorkerGateIn(transaction, {
    projectId: row.projectId,
    ticketId: row.ticketId,
    gate: input.gate,
    gateKey: input.gateKey,
    summary: input.summary,
  });
}
