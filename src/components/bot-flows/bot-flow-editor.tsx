import { initialBotFlowGraph } from "@/components/bot-flows/initial-bot-flow-graph";
import * as React from "react";
import "./bot-flow-studio.css";
import { Bot, Flag, GitBranch, MessageSquare, MoveRight, Plus, Send, Trash2 } from "lucide-react";
import { Button, Field, Input, Select } from "@/components/ui-kit";
import type { BotFlowGraph, BotFlowNode } from "../../../backend/src/bot-flows/bot-flow-policy";

const labels: Record<BotFlowNode["type"], string> = {
  start: "Início",
  message: "Mensagem",
  question: "Pergunta",
  condition: "Condição",
  transfer: "Transferir",
  end: "Encerrar fluxo",
};
const icons = {
  start: Bot,
  message: MessageSquare,
  question: MessageSquare,
  condition: GitBranch,
  transfer: Send,
  end: Flag,
};
/** Controlled draft editor: publishing and persistence remain explicit parent actions. */
export function BotFlowEditor({
  value,
  onChange,
  departments = [],
  readOnly = false,
}: {
  value: BotFlowGraph;
  onChange: (graph: BotFlowGraph) => void;
  departments?: Array<{ id: string; name: string }>;
  readOnly?: boolean;
}) {
  const [selectedId, setSelectedId] = React.useState(value.nodes[0]?.id ?? "");
  const [zoom, setZoom] = React.useState(1);
  const selected = value.nodes.find((node) => node.id === selectedId);
  const drag = React.useRef<{ id: string; x: number; y: number; left: number; top: number } | null>(
    null,
  );
  const update = (id: string, patch: Partial<BotFlowNode>) =>
    onChange({
      ...value,
      nodes: value.nodes.map((node) => (node.id === id ? { ...node, ...patch } : node)),
    });
  const add = (type: BotFlowNode["type"]) => {
    const node: BotFlowNode = {
      id: crypto.randomUUID(),
      type,
      x: 60 + (value.nodes.length % 4) * 240,
      y: 70 + Math.floor(value.nodes.length / 4) * 150,
    };
    onChange({ ...value, nodes: [...value.nodes, node] });
    setSelectedId(node.id);
  };
  const remove = (id: string) => {
    onChange({
      nodes: value.nodes.filter((node) => node.id !== id),
      edges: value.edges.filter((edge) => edge.source !== id && edge.target !== id),
    });
    setSelectedId("");
  };
  const width = Math.max(1050, ...value.nodes.map((node) => node.x + 240));
  const height = Math.max(500, ...value.nodes.map((node) => node.y + 130));
  return (
    <div className="bot-flow-studio">
      {!readOnly && (
        <aside className="bot-flow-palette">
          <div className="bot-flow-palette-heading">
            <Plus size={15} />
            Adicionar blocos
          </div>
          <p>Escolha uma etapa para o fluxo.</p>
          {(["message", "question", "condition", "transfer", "end"] as const).map((type) => {
            const Icon = icons[type];
            return (
              <button
                type="button"
                data-node-kind={type}
                key={type}
                onClick={() => add(type)}
                disabled={value.nodes.length >= 100}
              >
                <Icon size={18} />
                <span>{labels[type]}</span>
                <Plus size={13} />
              </button>
            );
          })}
          <div className="bot-flow-palette-tip">
            Arraste os blocos no canvas para organizar o atendimento.
          </div>
        </aside>
      )}
      <div className="bot-flow-workspace">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-1 p-3">
          <span className="mr-auto flex items-center gap-2 text-sm font-semibold">
            <Bot className="h-4 w-4" />
            Editor de fluxo
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setZoom(Math.max(0.5, zoom - 0.1))}
            aria-label="Diminuir zoom"
          >
            −
          </Button>
          <span className="text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setZoom(Math.min(1.5, zoom + 0.1))}
            aria-label="Aumentar zoom"
          >
            +
          </Button>
        </div>
        <div className="bot-flow-canvas" aria-label="Desenho do fluxo">
          <div style={{ width: width * zoom, height: height * zoom }}>
            <div
              className="relative origin-top-left"
              style={{ width, height, transform: `scale(${zoom})` }}
            >
              <svg
                className="pointer-events-none absolute inset-0"
                width={width}
                height={height}
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id="bot-edge-arrow"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
                  </marker>
                </defs>
                {value.edges.map((edge) => {
                  const from = value.nodes.find((node) => node.id === edge.source),
                    to = value.nodes.find((node) => node.id === edge.target);
                  return from && to ? (
                    <path
                      key={edge.id}
                      d={`M ${from.x + 200} ${from.y + 35} C ${from.x + 250} ${from.y + 35}, ${to.x - 50} ${to.y + 35}, ${to.x} ${to.y + 35}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="bot-flow-wire"
                      markerEnd="url(#bot-edge-arrow)"
                    />
                  ) : null;
                })}
              </svg>
              {value.nodes.map((node) => {
                const Icon = icons[node.type];
                return (
                  <button
                    type="button"
                    key={node.id}
                    data-node-kind={node.type}
                    className={`bot-flow-node ${selectedId === node.id ? "is-selected" : ""}`}
                    style={{ left: node.x, top: node.y }}
                    onClick={() => setSelectedId(node.id)}
                    onPointerDown={(event) => {
                      setSelectedId(node.id);
                      if (readOnly || event.button !== 0) return;
                      event.currentTarget.setPointerCapture(event.pointerId);
                      drag.current = {
                        id: node.id,
                        x: event.clientX,
                        y: event.clientY,
                        left: node.x,
                        top: node.y,
                      };
                    }}
                    onPointerMove={(event) => {
                      const start = drag.current;
                      if (!start || start.id !== node.id) return;
                      update(node.id, {
                        x: Math.max(0, start.left + (event.clientX - start.x) / zoom),
                        y: Math.max(0, start.top + (event.clientY - start.y) / zoom),
                      });
                    }}
                    onPointerUp={() => {
                      drag.current = null;
                    }}
                    onPointerCancel={() => {
                      drag.current = null;
                    }}
                  >
                    <span className="bot-flow-node-header">
                      <Icon className="h-4 w-4" />
                      {labels[node.type]}
                    </span>
                    <span className="bot-flow-port bot-flow-port-in" />
                    <span className="bot-flow-port bot-flow-port-out" />
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {node.text ||
                        (node.type === "transfer"
                          ? departments.find((dept) => dept.id === node.departmentId)?.name
                          : "Selecione para configurar")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="bot-flow-inspector space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <GitBranch className="h-4 w-4" />
          Etapa selecionada
        </h3>
        {!selected ? (
          <p className="text-xs text-muted-foreground">Selecione uma etapa no desenho.</p>
        ) : (
          <>
            <p className="text-sm font-medium">{labels[selected.type]}</p>
            {["message", "question"].includes(selected.type) && (
              <Field label="Mensagem">
                <textarea
                  disabled={readOnly}
                  value={selected.text ?? ""}
                  maxLength={4000}
                  onChange={(event) => update(selected.id, { text: event.target.value })}
                  className="min-h-28 w-full rounded-lg border border-border bg-control p-2 text-sm"
                />
              </Field>
            )}
            {selected.type === "transfer" && (
              <Field label="Departamento">
                <Select
                  disabled={readOnly}
                  value={selected.departmentId ?? ""}
                  onChange={(event) => update(selected.id, { departmentId: event.target.value })}
                >
                  <option value="">Selecione</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {!["end", "transfer"].includes(selected.type) && (
              <div className="space-y-3">
                <p className="flex items-center gap-2 text-xs font-semibold">
                  <MoveRight className="h-3 w-3" />
                  Próximas etapas
                </p>
                {value.edges
                  .filter((edge) => edge.source === selected.id)
                  .map((edge) => (
                    <div key={edge.id} className="space-y-2 rounded-lg border border-border p-2">
                      {selected.type === "condition" && (
                        <Field label="Resposta (use * para demais)">
                          <Input
                            disabled={readOnly}
                            value={edge.answer ?? ""}
                            onChange={(event) =>
                              onChange({
                                ...value,
                                edges: value.edges.map((item) =>
                                  item.id === edge.id
                                    ? { ...item, answer: event.target.value }
                                    : item,
                                ),
                              })
                            }
                          />
                        </Field>
                      )}
                      <Select
                        aria-label="Próxima etapa"
                        disabled={readOnly}
                        value={edge.target}
                        onChange={(event) =>
                          onChange({
                            ...value,
                            edges: value.edges.map((item) =>
                              item.id === edge.id ? { ...item, target: event.target.value } : item,
                            ),
                          })
                        }
                      >
                        {value.nodes
                          .filter((node) => node.type !== "start")
                          .map((node) => (
                            <option key={node.id} value={node.id}>
                              {labels[node.type]}
                              {node.text ? `: ${node.text.slice(0, 24)}` : ""}
                            </option>
                          ))}
                      </Select>
                      {!readOnly && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            onChange({
                              ...value,
                              edges: value.edges.filter((item) => item.id !== edge.id),
                            })
                          }
                        >
                          <Trash2 className="h-3 w-3" />
                          Remover conexão
                        </Button>
                      )}
                    </div>
                  ))}
                {!readOnly && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      selected.type !== "condition" &&
                      value.edges.some((edge) => edge.source === selected.id)
                    }
                    onClick={() => {
                      const target = value.nodes.find(
                        (node) => node.type !== "start" && node.id !== selected.id,
                      );
                      if (target)
                        onChange({
                          ...value,
                          edges: [
                            ...value.edges,
                            { id: crypto.randomUUID(), source: selected.id, target: target.id },
                          ],
                        });
                    }}
                  >
                    <Plus className="h-3 w-3" />
                    Conectar etapa
                  </Button>
                )}
              </div>
            )}
            {!readOnly && selected.type !== "start" && (
              <Button variant="ghost" size="sm" onClick={() => remove(selected.id)}>
                <Trash2 className="h-3 w-3" />
                Excluir etapa
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
