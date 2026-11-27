import { validateBotFlowGraph, type BotFlowGraph } from "./bot-flow-policy";

export type BotFlowCursor = {
  nodeId: string;
  waitingForAnswer: boolean;
  lastAnswer: string | null;
  steps: number;
};
export type BotFlowEffect =
  | { kind: "message"; nodeId: string; text: string }
  | { kind: "transfer"; nodeId: string; departmentId: string };
export type BotFlowAdvance = {
  cursor: BotFlowCursor;
  effects: BotFlowEffect[];
  status: "waiting" | "completed";
};

/** Pure interpreter. The caller must atomically persist effects and cursor with an inbound idempotency key. */
export function advanceBotFlow(
  graph: BotFlowGraph,
  previous?: BotFlowCursor,
  incomingAnswer?: string,
): BotFlowAdvance {
  const errors = validateBotFlowGraph(graph);
  if (errors.length) throw new Error(errors.join(" "));
  const cursor: BotFlowCursor = previous
    ? { ...previous }
    : {
        nodeId: graph.nodes.find((node) => node.type === "start")!.id,
        waitingForAnswer: false,
        lastAnswer: null,
        steps: 0,
      };
  const effects: BotFlowEffect[] = [];
  const next = (id: string) => graph.edges.find((edge) => edge.source === id)!.target;
  if (cursor.waitingForAnswer) {
    if (incomingAnswer === undefined) return { cursor, effects, status: "waiting" };
    if (graph.nodes.find((node) => node.id === cursor.nodeId)?.type !== "question")
      throw new Error("Espera do fluxo inválida.");
    cursor.lastAnswer = incomingAnswer.trim();
    cursor.waitingForAnswer = false;
    cursor.nodeId = next(cursor.nodeId);
  }
  for (let batch = 0; batch < 100; batch++) {
    if (++cursor.steps > 1000) throw new Error("O fluxo atingiu o limite de execução.");
    const node = graph.nodes.find((value) => value.id === cursor.nodeId);
    if (!node) throw new Error("Etapa de execução inexistente.");
    if (node.type === "end") return { cursor, effects, status: "completed" };
    if (node.type === "transfer") {
      effects.push({ kind: "transfer", nodeId: node.id, departmentId: node.departmentId! });
      return { cursor, effects, status: "completed" };
    }
    if (node.type === "message" || node.type === "question") {
      effects.push({ kind: "message", nodeId: node.id, text: node.text!.trim() });
      if (node.type === "question") {
        cursor.waitingForAnswer = true;
        return { cursor, effects, status: "waiting" };
      }
    }
    if (node.type === "condition") {
      const outgoing = graph.edges.filter((edge) => edge.source === node.id);
      const answer = cursor.lastAnswer?.trim().toLocaleLowerCase();
      const edge =
        outgoing.find((value) => value.answer?.trim().toLocaleLowerCase() === answer) ??
        outgoing.find((value) => value.answer?.trim() === "*");
      if (!edge) throw new Error("Não há saída para a resposta recebida.");
      cursor.nodeId = edge.target;
    } else cursor.nodeId = next(node.id);
  }
  throw new Error("O fluxo excedeu o limite de etapas sem aguardar resposta.");
}
