import { describe, it, expect } from "vitest";
import { advanceBotFlow } from "./bot-flow-engine";
import type { BotFlowGraph } from "./bot-flow-policy";
const graph = (): BotFlowGraph => ({
  nodes: [
    { id: "s", type: "start", x: 0, y: 0 },
    { id: "q", type: "question", text: "Qual setor?", x: 1, y: 1 },
    { id: "c", type: "condition", x: 2, y: 1 },
    { id: "t", type: "transfer", departmentId: "department", x: 3, y: 1 },
    { id: "e", type: "end", x: 3, y: 2 },
  ],
  edges: [
    { id: "a", source: "s", target: "q" },
    { id: "b", source: "q", target: "c" },
    { id: "c", source: "c", target: "t", answer: "Vendas" },
    { id: "d", source: "c", target: "e", answer: "*" },
  ],
});
describe("bot flow interpreter", () => {
  it("sends a question and waits for a new answer", () => {
    const result = advanceBotFlow(graph());
    expect(result.status).toBe("waiting");
    expect(result.effects).toEqual([{ kind: "message", nodeId: "q", text: "Qual setor?" }]);
  });
  it("does not repeat the question when no new inbound exists", () => {
    const first = advanceBotFlow(graph());
    expect(advanceBotFlow(graph(), first.cursor).effects).toEqual([]);
  });
  it("routes the answer without repeating prior messages", () => {
    const first = advanceBotFlow(graph());
    const result = advanceBotFlow(graph(), first.cursor, " vendas ");
    expect(result.status).toBe("completed");
    expect(result.effects).toEqual([{ kind: "transfer", nodeId: "t", departmentId: "department" }]);
    expect(first.cursor.waitingForAnswer).toBe(true);
  });
  it("uses the fallback branch for other answers", () => {
    const first = advanceBotFlow(graph());
    expect(advanceBotFlow(graph(), first.cursor, "outro").effects).toEqual([]);
  });
  it("limits execution across repeated question cycles", () => {
    const first = advanceBotFlow(graph());
    expect(() => advanceBotFlow(graph(), { ...first.cursor, steps: 1000 }, "vendas")).toThrow(
      "limite",
    );
  });
});
