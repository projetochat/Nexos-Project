export type BotFlowNode = {
  id: string;
  type: "start" | "message" | "question" | "condition" | "transfer" | "end";
  text?: string;
  departmentId?: string;
  x: number;
  y: number;
};
export type BotFlowEdge = { id: string; source: string; target: string; answer?: string };
export type BotFlowGraph = { nodes: BotFlowNode[]; edges: BotFlowEdge[] };

/** Pure publication checks. Tenant ownership of referenced departments is checked by persistence. */
export function validateBotFlowGraph(graph: BotFlowGraph): string[] {
  const errors: string[] = [];
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges))
    return ["Fluxo inválido."];
  if (graph.nodes.length > 100 || graph.edges.length > 200)
    return ["O fluxo excede o limite de etapas ou conexões."];
  if (
    graph.nodes.some(
      (node) =>
        !node ||
        typeof node !== "object" ||
        typeof node.id !== "string" ||
        typeof node.type !== "string" ||
        (node.text !== undefined && typeof node.text !== "string") ||
        (node.departmentId !== undefined && typeof node.departmentId !== "string"),
    ) ||
    graph.edges.some(
      (edge) =>
        !edge ||
        typeof edge !== "object" ||
        typeof edge.id !== "string" ||
        !edge.id ||
        typeof edge.source !== "string" ||
        typeof edge.target !== "string" ||
        (edge.answer !== undefined && typeof edge.answer !== "string"),
    )
  )
    return ["Etapas ou conexões inválidas."];
  const ids = new Set(graph.nodes.map((node) => node.id));
  if (ids.size !== graph.nodes.length || graph.nodes.some((node) => !node.id))
    errors.push("As etapas devem ter identificadores únicos.");
  const starts = graph.nodes.filter((node) => node.type === "start");
  if (starts.length !== 1) errors.push("Defina exatamente uma etapa de início.");
  if (new Set(graph.edges.map((edge) => edge.id)).size !== graph.edges.length)
    errors.push("As conexões devem ter identificadores únicos.");
  if (graph.edges.some((edge) => !ids.has(edge.source) || !ids.has(edge.target)))
    errors.push("Há conexões com etapas inexistentes.");
  for (const node of graph.nodes) {
    const outgoing = graph.edges.filter((edge) => edge.source === node.id);
    if (!["start", "message", "question", "condition", "transfer", "end"].includes(node.type))
      errors.push("Tipo de etapa inválido.");
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y))
      errors.push("Posição de etapa inválida.");
    if (["message", "question"].includes(node.type) && !node.text?.trim())
      errors.push("Preencha o texto de todas as mensagens e perguntas.");
    if ((node.text?.length ?? 0) > 4000)
      errors.push("O texto de uma etapa excede 4000 caracteres.");
    if (node.type === "transfer" && !node.departmentId)
      errors.push("Selecione o departamento de transferência.");
    if (
      ["end", "transfer"].includes(node.type)
        ? outgoing.length !== 0
        : node.type !== "condition" && outgoing.length !== 1
    )
      errors.push("Confira as saídas de cada etapa.");
    if (
      node.type === "condition" &&
      (outgoing.length < 2 ||
        outgoing.some((edge) => !edge.answer?.trim()) ||
        new Set(outgoing.map((edge) => edge.answer?.trim().toLocaleLowerCase())).size !==
          outgoing.length)
    )
      errors.push("Defina respostas diferentes para as saídas da condição.");
    if (node.type === "start" && graph.edges.some((edge) => edge.target === node.id))
      errors.push("O início não pode receber conexões.");
  }
  const reachable = new Set<string>();
  function visit(id: string) {
    if (reachable.has(id)) return;
    reachable.add(id);
    graph.edges.filter((edge) => edge.source === id).forEach((edge) => visit(edge.target));
  }
  if (starts.length === 1) {
    visit(starts[0].id);
    if (reachable.size !== ids.size) errors.push("Conecte todas as etapas ao início.");
  }
  // A question is a durable wait boundary. Every other cycle could send indefinitely.
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function hasImmediateCycle(id: string): boolean {
    if (visiting.has(id)) return true;
    if (visited.has(id) || graph.nodes.find((node) => node.id === id)?.type === "question")
      return false;
    visiting.add(id);
    const cycle = graph.edges
      .filter((edge) => edge.source === id)
      .some((edge) => hasImmediateCycle(edge.target));
    visiting.delete(id);
    visited.add(id);
    return cycle;
  }
  if (graph.nodes.some((node) => hasImmediateCycle(node.id)))
    errors.push("Um ciclo precisa aguardar uma resposta do contato.");
  return [...new Set(errors)];
}
