import type { Prisma } from "../generated/prisma";
import { normalizeAiSettings } from "./ai-capabilities";
/** Preserve agents while moving/removing their operational instance bindings. */
export async function replaceAiInstanceReferences(
  tx: Prisma.TransactionClient,
  tenantId: string,
  sourceId: string,
  destinationId: string | null,
) {
  const agents = await tx.aiAgent.findMany({
    where: {
      tenantId,
      module: "CHAT",
      settingsJson: { path: ["connectionIds"], array_contains: [sourceId] },
    },
    select: { id: true, settingsJson: true },
  });
  for (const agent of agents) {
    const settings = normalizeAiSettings(agent.settingsJson);
    settings.connectionIds = [
      ...new Set(
        settings.connectionIds.flatMap((id) =>
          id === sourceId ? (destinationId ? [destinationId] : []) : [id],
        ),
      ),
    ];
    if (!settings.connectionIds.length) {
      settings.automaticEnabled = false;
      settings.summaryOnClose = false;
    }
    await tx.aiAgent.update({
      where: { tenantId_id: { tenantId, id: agent.id } },
      data: { settingsJson: settings },
    });
  }
  if (agents.length)
    await tx.aiConversationControl.updateMany({
      where: { tenantId, agentId: { in: agents.map((a) => a.id) } },
      data: { revision: { increment: 1 }, pendingToken: null, pendingUntil: null },
    });
}
