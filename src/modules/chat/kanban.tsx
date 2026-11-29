import { ColorInput } from "@/components/trixus-library/color-input";
import { conversationAuthorizationScope } from "@/lib/conversation-query-authorization";
import * as React from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Columns3, Plus, Settings, Trash2, ArrowUp, ArrowDown, Info } from "lucide-react";
import { apiRequest } from "@/lib/trixus-api";
import {
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import { Button, Input, Select, Modal, SearchInput, Field } from "@/components/trixus-library";
import { toast } from "sonner";
type Stage = { id: string; name: string; color: string };
type Card = {
  id: string;
  protocol: string | null;
  status: string;
  contact: { name: string };
  stageId: string | null;
};
type Board = {
  tags?: { id: string; name: string }[];
  revision: number;
  stages: Stage[];
  items: Card[];
  next: string | null;
};
export function ChatKanban() {
  const user = usePresentedSession((s) => s.user);
  const client = useQueryClient();
  const navigate = useNavigate();
  const [status, setStatus] = React.useState("open");
  const [tagId, setTagId] = React.useState("");
  const canAccess = Boolean(
    user?.permissions?.some((p) => p === "kanban.access" || p === "kanban.configure"),
  );
  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<Stage[]>([]);
  const [busy, setBusy] = React.useState(false);
  const scope = JSON.stringify([moduleSessionQueryKey("chat"), user?.permissions, user?.role]);
  const key = ["chat-kanban", conversationAuthorizationScope(user), scope, status, search, tagId];
  React.useEffect(() => {
    setEditing(false);
    setDraft([]);
    setBusy(false);
  }, [scope]);
  const query = useInfiniteQuery({
    queryKey: key,
    enabled: Boolean(user?.empresaId && user?.id && canAccess),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiRequest<Board>(
        `/chat/kanban?${new URLSearchParams({ status, search, tagId, ...(pageParam ? { after: pageParam } : {}) })}`,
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
      if (owns()) toast.success("Etapas do Kanban salvas.");
    } catch (e) {
      if (!owns()) return;
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar as etapas.");
    } finally {
      if (owns()) setBusy(false);
    }
  }
  if (!canAccess)
    return (
      <p role="alert" className="p-4">
        Você não possui acesso ao Kanban.
      </p>
    );
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto flex items-center gap-2 font-semibold">
          <Columns3 className="h-4 w-4" />
          Kanban de Conversas
        </h2>

        {user?.permissions?.includes("kanban.configure") && (
          <Button
            variant="outline"
            className="ml-auto"
            disabled={!board}
            onClick={() => {
              setDraft(board?.stages ?? []);
              setEditing(true);
            }}
          >
            <Settings className="mr-1 h-4 w-4" />
            Configurar etapas
          </Button>
        )}
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[minmax(0,70fr)_minmax(0,15fr)_minmax(0,15fr)]">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <Field label="Busca">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar conversas..."
              ariaLabel="Buscar conversas"
              className="!w-full !flex-none min-w-0"
            />
          </Field>
        </div>
        <Field label="Etiquetas">
          <Select value={tagId} onChange={(e) => setTagId(e.target.value)} aria-label="Etiquetas">
            <option value="">Todas</option>
            {board?.tags?.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Situação">
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Situação das conversas"
          >
            <option value="open">Não encerradas</option>
            <option value="closed">Encerradas</option>
            <option value="all">Todas</option>
          </Select>
        </Field>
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
          {(board?.stages ?? []).map((stage) => (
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
                className="mb-3 flex h-[72px] flex-col justify-center px-4 py-2 font-medium"
                style={{
                  backgroundColor: stage.color,
                  color: contrastText(stage.color),
                  clipPath:
                    "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%, 10px 50%)",
                }}
              >
                <span className="block truncate" title={stage.name}>
                  {stage.name}
                </span>
                <span className="mt-1 block text-xs opacity-80">
                  {items.filter((c) => (c.stageId ?? "qualificar") === stage.id).length}
                  {" registros"}
                </span>
              </h3>
              {items
                .filter((c) => (c.stageId ?? "qualificar") === stage.id)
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
                        void navigate({
                          to: "/chat/$conversationId",
                          params: { conversationId: card.id },
                        });
                      }}
                    >
                      {card.protocol ? `#${card.protocol}` : "Sem protocolo"}
                    </button>
                    <p className="break-words text-sm">{card.contact.name}</p>
                    <p className="text-xs opacity-80">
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
                      value={card.stageId ?? "qualificar"}
                      disabled={busy}
                      onChange={(e) => void move(card.id, e.target.value || null)}
                    >
                      {board?.stages.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </article>
                ))}
            </section>
          ))}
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
        <div className="mb-3 flex justify-end">
          {" "}
          <Button
            variant="primary"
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
        </div>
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
              disabled={s.id === "qualificar"}
              onClick={() => setDraft((d) => d.filter((x) => x.id !== s.id))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-blue-50 p-3 text-sm text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Estas etapas são compartilhadas por toda a empresa. Mover uma conversa não altera o
            atendimento.
          </p>
        </div>
      </Modal>
    </div>
  );
}

function contrastText(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 155
    ? "#111827"
    : "#ffffff";
}
