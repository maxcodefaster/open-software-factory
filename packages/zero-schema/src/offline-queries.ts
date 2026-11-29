import { defineQueryWithType } from "@rocicorp/zero";
import { z } from "zod";
import { type FactoryZeroContext, type FactoryZeroSchema, zql } from "./schema";

const defineQuery = defineQueryWithType<FactoryZeroSchema, FactoryZeroContext>();
const projectIdInput = z.object({ projectId: z.uuid() });
const conversationIdInput = z.object({ conversationId: z.uuid() });
const ticketIdInput = z.object({ ticketId: z.uuid() });

function authorizedConversation(ctx: FactoryZeroContext) {
  const visible = zql.ticketConversation.where(({ cmp, or }) =>
    or(cmp("ticketId", "IS NOT", null), cmp("createdBy", ctx.userId)),
  );
  return ctx.systemManager
    ? visible
    : visible.whereExists("members", (member) => member.where("userId", ctx.userId));
}

export const conversationQueries = {
  byProject: defineQuery(projectIdInput, ({ args, ctx }) =>
    authorizedConversation(ctx).where("projectId", args.projectId),
  ),
  entries: defineQuery(conversationIdInput, ({ args, ctx }) =>
    zql.conversationEntry
      .where("conversationId", args.conversationId)
      .whereExists("conversation", (conversation) => {
        const visible = conversation.where(({ cmp, or }) =>
          or(cmp("ticketId", "IS NOT", null), cmp("createdBy", ctx.userId)),
        );
        return ctx.systemManager
          ? visible
          : visible.whereExists("members", (member) => member.where("userId", ctx.userId));
      })
      .orderBy("ordinal", "asc"),
  ),
};

export const requirementQueries = {
  byTicket: defineQuery(ticketIdInput, ({ args, ctx }) => {
    const query = zql.requirementRevision
      .where("ticketId", args.ticketId)
      .orderBy("ordinal", "desc");
    return ctx.systemManager
      ? query
      : query.whereExists("ticket", (ticket) =>
          ticket.whereExists("members", (member) => member.where("userId", ctx.userId)),
        );
  }),
};

export const changeQueries = {
  byProject: defineQuery(projectIdInput, ({ args, ctx }) => {
    const query = zql.change.where("projectId", args.projectId).orderBy("createdAt", "desc");
    return ctx.systemManager
      ? query
      : query.whereExists("members", (member) => member.where("userId", ctx.userId));
  }),
};
