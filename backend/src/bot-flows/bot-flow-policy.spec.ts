import { describe, it, expect } from "vitest";
import { validateBotFlowGraph, type BotFlowGraph } from "./bot-flow-policy";
const graph = (): BotFlowGraph => ({
  nodes: [
    { id: "s", type: "start", x: 0, y: 0 },
    { id: "m", type: "message", text: "Olá", x: 100, y: 0 },
    { id: "e", type: "end", x: 200, y: 0 },
  ],
  edges: [
    { id: "a", source: "s", target: "m" },
    { id: "b", source: "m", target: "e" },
  ],
});
describe("bot publication graph", () => {
  it("accepts a connected terminating flow", () =>
    expect(validateBotFlowGraph(graph())).toEqual([]));
  it("rejects a broken connection", () => {
    const g = graph();
    g.edges[1].target = "missing";
    expect(validateBotFlowGraph(g)).toContain("Há conexões com etapas inexistentes.");
  });
  it("rejects unattended message loops", () => {
    const g = graph();
    g.edges[1].target = "m";
    expect(validateBotFlowGraph(g)).toContain("Um ciclo precisa aguardar uma resposta do contato.");
  });
  it("allows loops through a question wait boundary", () => {
    const g = graph();
    g.nodes[2].type = "question";
    g.nodes[2].text = "Continuar?";
    g.edges.push({ id: "c", source: "e", target: "m" });
    expect(validateBotFlowGraph(g)).toEqual([]);
  });
  it("requires message text", () => {
    const g = graph();
    g.nodes[1].text = " ";
    expect(validateBotFlowGraph(g)).toContain(
      "Preencha o texto de todas as mensagens e perguntas.",
    );
  });
  it("rejects unreachable steps", () => {
    const g = graph();
    g.nodes.push({ id: "orphan", type: "end", x: 0, y: 100 });
    expect(validateBotFlowGraph(g)).toContain("Conecte todas as etapas ao início.");
  });
});
