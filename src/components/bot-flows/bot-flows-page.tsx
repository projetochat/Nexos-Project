import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Plus, TriangleAlert } from "lucide-react";
import { AppShell, PageContainer } from "@/components/app-shell";
import { Button, Card, Field, Input, SectionHeader, Select } from "@/components/ui-kit";
import { Modal, ConfirmDialog } from "@/components/modal";
import { apiRequest, connectionsApi, organizationApi } from "@/lib/trixus-api";
import {
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
import { BotFlowEditor } from "./bot-flow-editor";
import { initialBotFlowGraph } from "@/components/bot-flows/initial-bot-flow-graph";
import type { BotFlowGraph } from "../../../backend/src/bot-flows/bot-flow-policy";

type Flow = {
  id: string;
  name: string;
  revision: number;
  graph: BotFlowGraph;
  bindings?: Array<{ connectionId: string; name: string }>;
};
type Draft = { id?: string; name: string; revision: number; graph: BotFlowGraph };
export function BotFlowsPage() {
  const user = usePresentedSession((state) => state.user);
  const client = useQueryClient();
  const can = (permission: string) => user?.permissions?.includes(permission as never) ?? false;
  const key = ["trixus", "bot-flows", user?.empresaId, user?.id];
  const flows = useQuery({
    queryKey: key,
    queryFn: () => apiRequest<Flow[]>("/chat/bot-flows"),
    enabled: can("bot_flows.read"),
  });
  const connections = useQuery({
    queryKey: [...key, "connections"],
    queryFn: connectionsApi.listChatScope,
    enabled: can("bot_flows.update"),
  });
  const departments = useQuery({
    queryKey: [...key, "departments"],
    queryFn: organizationApi.listDepartments,
    enabled: can("bot_flows.create") || can("bot_flows.update"),
  });
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [saved, setSaved] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [discardOpen, setDiscardOpen] = React.useState(false);
  const [action, setAction] = React.useState<{ flow: Flow; connectionId?: string } | null>(null);
  const applyAction = async () => {
    if (!action) return;
    setBusy(true);
    setError("");
    const guard = captureUnifiedSessionRequestGuard();
    try {
      await apiRequest(
        `/chat/bot-flows/${action.flow.id}/${action.connectionId ? "unbind" : "archive"}`,
        {
          method: "POST",
          body: JSON.stringify({
            expectedRevision: action.flow.revision,
            ...(action.connectionId ? { connectionId: action.connectionId } : {}),
          }),
        },
      );
      guard();
      setAction(null);
      await client.invalidateQueries({ queryKey: key });
    } catch (reason) {
      guard();
      setError(reason instanceof Error ? reason.message : "Não foi possível concluir a alteração.");
    } finally {
      setBusy(false);
    }
  };
  const closeEditor = () => {
    if (busy) return;
    if (dirty) setDiscardOpen(true);
    else setDraft(null);
  };
  const [connectionId, setConnectionId] = React.useState("");
  const [publishOpen, setPublishOpen] = React.useState(false);
  const dirty = !!draft && JSON.stringify(draft) !== saved;
  const open = (flow?: Flow) => {
    const next: Draft = flow
      ? {
          id: flow.id,
          name: flow.name,
          revision: flow.revision,
          graph: structuredClone(flow.graph),
        }
      : { name: "", revision: 0, graph: initialBotFlowGraph() };
    setDraft(next);
    setSaved(JSON.stringify(next));
    setError("");
    setNotice("");
    setConnectionId("");
  };
  const save = async () => {
    if (!draft) return;
    setError("");
    setNotice("");
    if (!draft.name.trim()) {
      setError("Preencha o nome do fluxo.");
      return;
    }
    setBusy(true);
    const guard = captureUnifiedSessionRequestGuard();
    try {
      const next = await apiRequest<Flow>(
        draft.id ? `/chat/bot-flows/${draft.id}` : "/chat/bot-flows",
        {
          method: draft.id ? "PATCH" : "POST",
          body: JSON.stringify({
            name: draft.name,
            graph: draft.graph,
            expectedRevision: draft.revision,
          }),
        },
      );
      guard();
      setDraft(next);
      setSaved(JSON.stringify(next));
      await client.invalidateQueries({ queryKey: key });
      setNotice("Rascunho salvo. Publique para ativar na instância.");
    } catch (reason) {
      guard();
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o fluxo.");
    } finally {
      setBusy(false);
    }
  };
  const publish = async () => {
    if (!draft?.id || !connectionId || dirty) return;
    setBusy(true);
    setError("");
    const guard = captureUnifiedSessionRequestGuard();
    try {
      await apiRequest(`/chat/bot-flows/${draft.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ connectionId, expectedRevision: draft.revision }),
      });
      guard();
      setPublishOpen(false);
      setNotice("Fluxo publicado para as novas conversas individuais da instância.");
      await client.invalidateQueries({ queryKey: key });
    } catch (reason) {
      guard();
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar o fluxo.");
    } finally {
      setBusy(false);
    }
  };
  const editable = draft?.id ? can("bot_flows.update") : can("bot_flows.create");
  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Fluxo de Bot"
          subtitle={
            flows.isLoading
              ? "Carregando fluxos…"
              : flows.isError
                ? undefined
                : `${flows.data?.length ?? 0} ${(flows.data?.length ?? 0) === 1 ? "registro" : "registros"}.`
          }
          actions={
            can("bot_flows.create") ? (
              <Button onClick={() => open()}>
                <Plus className="h-4 w-4" />
                Novo fluxo
              </Button>
            ) : undefined
          }
        />
        {flows.isError ? (
          <Card>
            <p role="alert">Não foi possível carregar os fluxos.</p>
          </Card>
        ) : flows.isLoading ? (
          <Card>Carregando fluxos…</Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-4">
            {flows.data?.map((flow) => (
              <Card key={flow.id}>
                <h2 className="flex items-center gap-2 font-semibold">
                  <Bot className="h-5 w-5 text-primary" />
                  {flow.name}
                </h2>
                <p className="my-3 text-xs text-muted-foreground">
                  Versão do rascunho: {flow.revision} · {flow.graph.nodes.length} etapas
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => open(flow)}>
                    {can("bot_flows.update") ? "Editar fluxo" : "Visualizar"}
                  </Button>
                  {can("bot_flows.delete") && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy || !!flow.bindings?.length}
                      onClick={() => {
                        setError("");
                        setAction({ flow });
                      }}
                    >
                      Excluir
                    </Button>
                  )}
                </div>
                {flow.bindings?.map((binding) => (
                  <div
                    key={binding.connectionId}
                    className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2 text-xs"
                  >
                    <span>Ativo: {binding.name}</span>
                    {can("bot_flows.update") && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setError("");
                          setAction({ flow, connectionId: binding.connectionId });
                        }}
                      >
                        Desativar
                      </Button>
                    )}
                  </div>
                ))}
              </Card>
            ))}
            {!flows.data?.length && (
              <Card className="col-span-full grid min-h-48 place-content-center text-center">
                <Bot className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden="true" />
                <h3 className="font-semibold">Nenhum fluxo encontrado.</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Cadastre um fluxo para começar.
                </p>
              </Card>
            )}
          </div>
        )}
        <Modal
          open={!!draft}
          onClose={closeEditor}
          title={draft?.id ? "Editar Fluxo de Bot" : "Novo Fluxo de Bot"}
          size="xl"
          className="bot-flow-dialog !max-w-[96vw]"
          dismissible={!busy}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={closeEditor}>
                Cancelar
              </Button>
              {draft?.id && can("bot_flows.update") && (
                <Button
                  variant="secondary"
                  disabled={busy || dirty}
                  onClick={() => setPublishOpen(true)}
                >
                  Publicar
                </Button>
              )}
              {editable && (
                <Button disabled={busy || !dirty} onClick={() => void save()}>
                  {busy ? "Salvando…" : "Salvar rascunho"}
                </Button>
              )}
            </>
          }
        >
          {draft && (
            <div className="space-y-4">
              <Field label="Nome do fluxo">
                <Input
                  required
                  maxLength={120}
                  disabled={!editable || busy}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </Field>
              <BotFlowEditor
                value={draft.graph}
                onChange={(graph) => setDraft({ ...draft, graph })}
                departments={departments.data?.filter((dept) => dept.active)}
                readOnly={!editable || busy}
              />
              {notice && (
                <p
                  role="status"
                  className="rounded-lg bg-blue-50 p-3 text-sm text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
                >
                  {notice}
                </p>
              )}
              {error && (
                <p
                  role="alert"
                  className="flex gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-600 dark:bg-rose-950/20"
                >
                  <TriangleAlert className="h-4 w-4 shrink-0" />
                  {error}
                </p>
              )}
            </div>
          )}
        </Modal>
        <ConfirmDialog
          open={!!action}
          title={action?.connectionId ? "Desativar fluxo?" : "Excluir fluxo?"}
          description={
            <div className="space-y-3">
              <p>
                {action?.connectionId
                  ? "O fluxo deixará de responder nesta instância. Execuções e mensagens ainda pendentes serão interrompidas."
                  : "O fluxo será arquivado. Seu histórico será preservado."}
              </p>
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
            </div>
          }
          confirmLabel={action?.connectionId ? "Desativar" : "Excluir"}
          destructive
          onClose={() => {
            if (!busy) setAction(null);
          }}
          onConfirm={applyAction}
        />
        <ConfirmDialog
          open={discardOpen}
          title="Descartar alterações?"
          description="As alterações não salvas do fluxo serão perdidas."
          confirmLabel="Descartar"
          destructive
          onClose={() => setDiscardOpen(false)}
          onConfirm={() => {
            setDiscardOpen(false);
            setDraft(null);
          }}
        />
        <Modal
          open={publishOpen}
          onClose={() => {
            if (!busy) setPublishOpen(false);
          }}
          title="Publicar fluxo"
          dismissible={!busy}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setPublishOpen(false)}>
                Cancelar
              </Button>
              <Button disabled={busy || !connectionId || dirty} onClick={() => void publish()}>
                Publicar
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <Field label="Instância">
              <Select
                value={connectionId}
                disabled={busy}
                onChange={(event) => setConnectionId(event.target.value)}
              >
                <option value="">Selecione a instância</option>
                {connections.data?.map((connection) => (
                  <option key={connection.id} value={connection.id}>
                    {connection.name}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-sm text-muted-foreground">
              O fluxo substituirá as mensagens de saudação e ausência para novas conversas
              individuais. Cada instância permite um fluxo ativo.
            </p>
            {error && (
              <p
                role="alert"
                className="flex gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-600"
              >
                <TriangleAlert className="h-4 w-4 shrink-0" />
                {error}
              </p>
            )}
          </div>
        </Modal>
      </PageContainer>
    </AppShell>
  );
}
