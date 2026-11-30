import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { BrainCircuit } from "lucide-react";
import { Modal, Button, Select, Textarea, Alert } from "@/components/trixus-library";
import { aiApi, type ApiAiTicketDraft } from "@/lib/trixus-api";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";

export function ConversationAiPanel({
  conversationId,
  onTicket,
}: {
  conversationId: string;
  onTicket: (draft: ApiAiTicketDraft) => void;
}) {
  const user = usePresentedSession((s) => s.user);
  const canRead = user?.permissions?.includes("ai_agents.read") === true;
  const canSend = user?.permissions?.includes("messages.send") === true;
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(entitlements.data?.features, !!entitlements.data);
  const [open, setOpen] = React.useState(false);
  const [agentId, setAgentId] = React.useState("");
  const [question, setQuestion] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<Awaited<ReturnType<typeof aiApi.runChat>> | null>(
    null,
  );
  const agents = useQuery({
    queryKey: ["trixus", "ai", "chat-agents", user?.empresaId, user?.id],
    queryFn: () => aiApi.listAgents({ all: true }),
    enabled: canRead,
    refetchInterval: 30000,
  });
  const hasChatAgent = (agents.data ?? []).some((agent) => agent.module === "CHAT");
  const control = useQuery({
    queryKey: ["trixus", "ai", "control", user?.empresaId, user?.id, conversationId],
    queryFn: () => aiApi.control(conversationId),
    enabled: canRead && hasChatAgent,
    refetchInterval: 5000,
  });
  React.useEffect(() => {
    setResult(null);
    setQuestion("");
    setError("");
  }, [conversationId]);
  const available = (agents.data ?? []).filter(
    (a) => a.module === "CHAT" && a.active && a.connection.active,
  );
  const selected = available.find((a) => a.id === agentId);
  const canSuggest =
    selected?.functionality === "SUGGESTION" || selected?.settings?.suggestionEnabled === true;
  const canSummarize =
    selected?.functionality === "SUMMARY" || selected?.settings?.summaryEnabled === true;
  async function perform(action: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    try {
      await action();
      await control.refetch();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!canRead || !hasChatAgent) return null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-surface-1 px-3 py-2 text-xs">
        <span>
          {control.data?.controller === "COPILOT"
            ? "Copiloto de IA"
            : control.data?.controller === "ATTENDANT"
              ? "Atendente de IA"
              : "Atendimento humano"}
        </span>
        {control.data?.alertJson && (
          <span role="alert" className="text-destructive">
            {control.data.alertJson.reason ?? "Intervenção humana solicitada"}
          </span>
        )}
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <BrainCircuit className="h-4 w-4" /> Agentes de IA
        </Button>
        {canSend && control.data && control.data.controller !== "HUMAN" && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => perform(() => aiApi.setControl(conversationId, "retake"))}
          >
            Retomar controle
          </Button>
        )}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Assistência de IA" size="lg">
        <div className="space-y-3">
          <Alert tone="info" title="Interação privada">
            As perguntas e respostas deste painel são privadas. Somente ao acionar o Copiloto ou
            Atendente a IA passa a responder ao cliente.
          </Alert>
          <Select
            value={agentId}
            onChange={(e) => {
              setAgentId(e.target.value);
              setResult(null);
            }}
            disabled={busy}
            aria-label="Agente de IA"
          >
            <option value="">Selecione o agente</option>
            {available.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} —{" "}
                {a.functionality === "SUMMARY"
                  ? "Gerar Resumo"
                  : a.functionality === "SUGGESTION"
                    ? "Sugestão"
                    : a.functionality === "COPILOT"
                      ? "Copiloto"
                      : "Atendente"}
              </option>
            ))}
          </Select>
          {!available.length && !agents.isPending && (
            <p className="text-sm text-muted-foreground">Nenhum agente de Chat ativo disponível.</p>
          )}
          {selected?.functionality !== "SUMMARY" && (
            <Textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Pergunte, peça uma análise ou uma sugestão de resposta…"
              maxLength={4000}
              disabled={busy}
            />
          )}
          <div className="flex flex-wrap gap-2">
            {selected && selected.functionality !== "ATTENDANT" && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  perform(async () =>
                    setResult(
                      await aiApi.runChat({
                        conversationId,
                        agentId,
                        functionality: selected.functionality!,
                        question,
                      }),
                    ),
                  )
                }
              >
                {busy
                  ? "Analisando…"
                  : selected.functionality === "SUMMARY"
                    ? "Gerar Resumo"
                    : "Consultar IA"}
              </Button>
            )}
            {canSuggest && selected?.functionality !== "SUGGESTION" && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  perform(async () =>
                    setResult(
                      await aiApi.runChat({
                        conversationId,
                        agentId,
                        functionality: "SUGGESTION",
                        question,
                      }),
                    ),
                  )
                }
              >
                Sugerir resposta
              </Button>
            )}
            {canSummarize && selected?.functionality !== "SUMMARY" && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  perform(async () =>
                    setResult(
                      await aiApi.runChat({ conversationId, agentId, functionality: "SUMMARY" }),
                    ),
                  )
                }
              >
                Gerar Resumo
              </Button>
            )}
            {canSend &&
              selected &&
              ["COPILOT", "ATTENDANT"].includes(selected.functionality ?? "") && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    perform(() => aiApi.setControl(conversationId, "takeover", agentId))
                  }
                >
                  Acionar {selected.functionality === "COPILOT" ? "Copiloto" : "Atendente de IA"}
                </Button>
              )}
            {canSend && control.data?.automaticSuspended && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => perform(() => aiApi.setControl(conversationId, "reenable"))}
              >
                Reabilitar automático
              </Button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {result && (
            <div className="space-y-3 rounded-xl border border-border p-3">
              <p className="whitespace-pre-wrap text-sm">{result.answer || result.summary}</p>
              {Object.entries(result.blocks ?? {}).map(([key, block]) => (
                <div key={key}>
                  <strong className="text-sm">
                    {{
                      reason: "Motivo do contato",
                      situation: "Situação estimada",
                      sentiment: "Sentimento estimado",
                      pending: "Pendências",
                      quality: "Avaliação estimada",
                    }[key] ?? key}
                  </strong>
                  <p className="whitespace-pre-wrap text-sm">
                    {typeof block?.text === "string" ? block.text : "Não identificado"}
                  </p>
                </div>
              ))}
              {result.warnings?.map((w) => (
                <p key={w} className="text-xs text-muted-foreground">
                  {w}
                </p>
              ))}
              {(result.functionality === "SUMMARY" || selected?.functionality === "SUMMARY") &&
                modules.tickets &&
                user?.permissions?.includes("tickets.create") && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      perform(async () => {
                        onTicket(await aiApi.summaryTicketDraft(result.executionId));
                        setOpen(false);
                      })
                    }
                  >
                    Usar resumo para gerar chamado
                  </Button>
                )}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
