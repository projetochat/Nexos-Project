import { ColorInput } from "@/components/trixus-library/color-input";
import { conversationAuthorizationScope } from "@/lib/conversation-query-authorization";
import * as React from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Columns3, Plus, Settings, Trash2, ArrowUp, ArrowDown, ArrowLeft } from "lucide-react";
import { apiRequest } from "@/lib/trixus-api";
import {
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import { Button, Input, Select, Modal, SearchInput } from "@/components/trixus-library";
import { toast } from "sonner";
type Stage = { id: string; name: string; color: string };
type Card = {
  id: string;
  protocol: string | null;
  status: string;
  contact: { name: string };
  stageId: string | null;
};
type Board = { revision: number; stages: Stage[]; items: Card[]; next: string | null };
export function ChatKanban({ onBack }: { onBack: () => void }) {
  const user = usePresentedSession((s) => s.user);
  const client = useQueryClient();
  const navigate = useNavigate();
  const [status, setStatus] = React.useState("open");
  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<Stage[]>([]);
  const [busy, setBusy] = React.useState(false);
  const scope = JSON.stringify([moduleSessionQueryKey("chat"), user?.permissions, user?.role]);
  const key = ["chat-kanban", conversationAuthorizationScope(user), scope, status, search];
  React.useEffect(() => {
    setEditing(false);
    setDraft([]);
    setBusy(false);
  }, [scope]);
  const query = useInfiniteQuery({
    queryKey: key,
    enabled: Boolean(user?.empresaId && user?.id),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiRequest<Board>(
        `/chat/kanban?${new URLSearchParams({ status, search, ...(pageParam ? { after: pageParam } : {}) })}`,
      ),
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const board = query.data?.pages[0];
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const refresh = () => client.invalidateQueries({ queryKey: ["chat-kanban"] });
  async function move(id: string, stageId: string | null) {
    if (!board || busy) return;
    const checkOwner = captureUnifiedSessionRequestGuard();
    const owns = () => {
      try {
        checkOwner();
        return true;
      } catch {
        return false;
      }
    };
    setBusy(true);
    try {
      await apiRequest("/chat/kanban/card", {
        method: "PATCH",
        body: JSON.stringify({ revision: board.revision, conversationId: id, stageId }),
      });
      if (!owns()) return;
      await refresh();
    } catch (e) {
      if (!owns()) return;
      toast.error(e instanceof Error ? e.message : "Não foi possível mover a conversa.");
      await refresh();
    } finally {
      if (owns()) setBusy(false);
    }
  }
  async function save() {
    if (!board) return;
    const checkOwner = captureUnifiedSessionRequestGuard();
    const owns = () => {
      try {
        checkOwner();
        return true;
      } catch {
        return false;
      }
    };
    setBusy(true);
    try {
      await apiRequest("/chat/kanban/configuration", {
        method: "PATCH",
        body: JSON.stringify({ revision: board.revision, stages: draft }),
      });
      if (!owns()) return;
      setEditing(false);
      await refresh();
    } catch (e) {
      if (!owns()) return;
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar as etapas.");
    } finally {
      if (owns()) setBusy(false);
    }
  }
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto flex items-center gap-2 font-semibold">
          <Columns3 className="h-4 w-4" />
          Kanban de Conversas
        </h2>
        <Button
          variant="outline"
          onClick={onBack}
          title="Voltar para o modo Chat"
          className="chat-kanban-back-button"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Conversas
        </Button>
        {user?.permissions?.includes("chat.configure") && (
          <Button
            variant="outline"
            disabled={!board}
            onClick={() => {
              setDraft(board?.stages ?? []);
              setEditing(true);
            }}
          >
            <Settings className="mr-1 h-4 w-4" />
            Etapas
          </Button>
        )}
      </div>
      <div className="flex gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Buscar conversa..."
          className="min-w-0 flex-1"
        />
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          aria-label="Situação das conversas"
        >
          <option value="open">Não encerradas</option>
          <option value="closed">Encerradas</option>
          <option value="all">Todas</option>
        </Select>
      </div>
      {query.isError ? (
        <div role="alert">
          {"Não foi possível carregar o Kanban. "}
          <Button onClick={() => query.refetch()}>Tentar novamente</Button>
        </div>
      ) : query.isPending ? (
        <p>Carregando Kanban...</p>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3 overflow-auto">
          {[{ id: "", name: "Sem etapa", color: "#64748b" }, ...(board?.stages ?? [])].map(
            (stage) => (
              <section
                key={stage.id}
                className="w-72 shrink-0 rounded-xl border border-border bg-muted/30 p-3"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain");
                  if (items.some((c) => c.id === id)) void move(id, stage.id || null);
                }}
                aria-label={stage.name}
              >
                <h3
                  className="mb-3 border-l-4 pl-2 font-medium"
                  style={{ borderColor: stage.color }}
                >
                  {stage.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    {items.filter((c) => (c.stageId ?? "") === stage.id).length}
                    {" carregadas"}
                  </span>
                </h3>
                {items
                  .filter((c) => (c.stageId ?? "") === stage.id)
                  .map((card) => (
                    <article
                      key={card.id}
                      draggable={!busy}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", card.id)}
                      className="mb-2 space-y-2 rounded-lg border border-border bg-background p-3 shadow-sm"
                    >
                      <button
                        className="text-sm text-blue-600 hover:underline"
                        onClick={() => {
                          onBack();
                          void navigate({
                            to: "/chat/$conversationId",
                            params: { conversationId: card.id },
                          });
                        }}
                      >
                        {card.protocol ? `#${card.protocol}` : "Sem protocolo"}
                      </button>
                      <p className="break-words text-sm">{card.contact.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(
                          {
                            ABERTA: "Aberta",
                            EM_ANDAMENTO: "Em atendimento",
                            AGUARDANDO: "Aguardando",
                            FECHADA: "Encerrada",
                          } as Record<string, string>
                        )[card.status] ?? card.status}
                      </p>
                      <Select
                        aria-label={`Etapa de ${card.contact.name}`}
                        value={card.stageId ?? ""}
                        disabled={busy}
                        onChange={(e) => void move(card.id, e.target.value || null)}
                      >
                        <option value="">Sem etapa</option>
                        {board?.stages.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    </article>
                  ))}
              </section>
            ),
          )}
        </div>
      )}
      {query.hasNextPage && (
        <Button disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          Carregar mais conversas
        </Button>
      )}
      <Modal
        open={editing}
        onClose={() => !busy && setEditing(false)}
        title="Etapas do Kanban"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              Salvar
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted-foreground">
          Estas etapas pertencem somente ao seu usuário nesta empresa. Mover uma conversa não altera
          o atendimento.
        </p>
        {draft.map((s, i) => (
          <div key={s.id} className="mb-2 flex gap-2">
            <Input
              aria-label="Nome da etapa"
              className="min-w-0 flex-1"
              maxLength={80}
              value={s.name}
              onChange={(e) =>
                setDraft((d) => d.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))
              }
            />
            <div className="w-32 shrink-0">
              <ColorInput
                label="Cor da etapa"
                value={s.color}
                onChange={(color) =>
                  setDraft((d) => d.map((x) => (x.id === s.id ? { ...x, color } : x)))
                }
              />
            </div>
            <Button
              variant="outline"
              aria-label="Mover etapa para cima"
              disabled={!i}
              onClick={() =>
                setDraft((d) => {
                  const a = [...d];
                  [a[i - 1], a[i]] = [a[i], a[i - 1]];
                  return a;
                })
              }
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              aria-label="Excluir etapa"
              onClick={() => setDraft((d) => d.filter((x) => x.id !== s.id))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          disabled={draft.length >= 20}
          onClick={() =>
            setDraft((d) => [
              ...d,
              { id: crypto.randomUUID(), name: "Nova etapa", color: "#3b82f6" },
            ])
          }
        >
          <Plus className="h-4 w-4" />
          Adicionar etapa
        </Button>
      </Modal>
    </div>
  );
}
