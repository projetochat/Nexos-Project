import type { BotFlowGraph } from "../../../backend/src/bot-flows/bot-flow-policy";
export function initialBotFlowGraph(): BotFlowGraph {
  return { nodes: [{ id: crypto.randomUUID(), type: "start", x: 40, y: 70 }], edges: [] };
}
