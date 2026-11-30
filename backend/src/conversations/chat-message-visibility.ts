import { ConversationType, MessageDirection, MessageType, Prisma } from "../generated/prisma";

/** Catalog synchronization alone is not a Chat activity. Do not hide direct drafts. */
export function chatMessageVisibilityWhere(): Prisma.ConversationWhereInput {
  return {
    OR: [
      { AND: [{ isGroup: false }, { conversationType: { not: ConversationType.GROUP } }] },
      {
        messages: {
          some: {
            direction: { in: [MessageDirection.INBOUND, MessageDirection.OUTBOUND] },
            type: { not: MessageType.SYSTEM },
          },
        },
      },
    ],
  };
}
