import { Switch } from "@/components/ui/switch";
import { useEffect, useState } from "react";
import { Phone, Copy, Download } from "lucide-react";
import { Button, Input, Modal } from "@/components/trixus-library";
import { apiRequest } from "@/lib/trixus-api";
type Call = {
  id: string;
  mode: string;
  hostName: string;
  guestName: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
};
type Transcript = {
  room: Call;
  chunks: Array<{
    speaker: string;
    speakerName?: string;
    sequence: number;
    start_ms: number;
    content: string | null;
    status: string;
    error: string | null;
  }>;
};
function lines(value: Transcript) {
  return value.chunks.map(
    (c) =>
      `${Math.floor(c.start_ms / 60000)
        .toString()
        .padStart(2, "0")}:${Math.floor((c.start_ms / 1000) % 60)
        .toString()
        .padStart(
          2,
          "0",
        )} — ${c.speakerName ?? (c.speaker === "HOST" ? value.room.hostName : value.room.guestName)}: ${c.content ?? (c.status === "EXPIRED" ? "Conteúdo removido pela política de retenção." : (c.error ?? "Processamento pendente."))}`,
  );
}
export function NativeCallHistory({
  conversationId,
  canExport = false,
  dark = false,
  inline = false,
}: {
  conversationId: string;
  canExport?: boolean;
  dark?: boolean;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [calls, setCalls] = useState<Call[]>(),
    [value, setValue] = useState<Transcript>(),
    [query, setQuery] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    setValue(undefined);
    setCalls(undefined);
    setError("");
    if (!open) return;
    let alive = true;
    void apiRequest<Call[]>(`/conversations/${conversationId}/calls`)
      .then((v) => {
        if (alive) setCalls(v);
      })
      .catch(() => {
        if (alive) setError("Não foi possível carregar as chamadas.");
      });
    return () => {
      alive = false;
    };
  }, [conversationId, open]);
  async function select(id: string) {
    setError("");
    setValue(undefined);
    try {
      setValue(await apiRequest<Transcript>(`/conversations/${conversationId}/calls/${id}`));
    } catch {
      setError("Não foi possível carregar a transcrição.");
    }
  }
  const text = value ? lines(value).join("\n") : "";
  const content = (
    <div className="space-y-3">
      {error && <p role="alert">{error}</p>}
      {!calls && !error && <p role="status">Carregando chamadas…</p>}
      {calls?.length === 0 && <p>Nenhuma chamada registrada.</p>}
      <div className="flex flex-wrap gap-2">
        {calls?.map((c) => (
          <Button key={c.id} onClick={() => void select(c.id)}>
            {new Date(c.createdAt).toLocaleString("pt-BR").replace(",", "")} ·{" "}
            {c.mode === "VIDEO" ? "Vídeo" : "Áudio"}
          </Button>
        ))}
      </div>
      {value && (
        <>
          <p className="text-xs text-muted-foreground">
            Transcrição automática; pode conter erros. {value.room.hostName} /{" "}
            {value.room.guestName}
          </p>
          <div className="flex gap-2">
            <Input
              aria-label="Buscar na transcrição"
              placeholder="Buscar na transcrição…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button
              aria-label="Copiar transcrição"
              title="Copiar transcrição"
              onClick={() =>
                void navigator.clipboard
                  .writeText(text)
                  .catch(() => setError("Não foi possível copiar a transcrição."))
              }
            >
              <Copy size={16} />
            </Button>
            {canExport && (
              <Button
                aria-label="Exportar transcrição"
                title="Exportar transcrição"
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob([text], { type: "text/plain;charset=utf-8" }),
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "transcricao-chamada.txt";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                <Download size={18} />
              </Button>
            )}
          </div>
          <div className="max-h-80 space-y-2 overflow-y-auto text-sm">
            {value.chunks.length === 0 ? (
              <p>Nenhum trecho transcrito.</p>
            ) : (
              lines(value)
                .filter((line) =>
                  line
                    .normalize("NFD")
                    .replace(/\p{M}/gu, "")
                    .toLowerCase()
                    .includes(query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()),
                )
                .map((line, i) => <p key={i}>{line}</p>)
            )}
          </div>
        </>
      )}
    </div>
  );
  if (inline)
    return (
      <section className="rounded-xl border border-border p-3" aria-label="Histórico de chamadas">
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="flex items-center gap-2 font-semibold">
            <Phone size={16} />
            Histórico de chamadas
          </span>
          <Switch
            checked={open}
            onCheckedChange={setOpen}
            aria-label="Mostrar histórico de chamadas"
            title="Mostrar ou ocultar histórico de chamadas"
          />
        </label>
        <p className="mt-2 text-xs text-muted-foreground">
          Consulte as chamadas deste atendimento e suas transcrições.
        </p>
        {open && <div className="mt-3">{content}</div>}
      </section>
    );
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        title="Histórico de chamadas"
        aria-label="Histórico de chamadas"
        onClick={() => setOpen(true)}
      >
        <Phone className="h-3.5 w-3.5" />
      </Button>
      <Modal
        className={dark ? "trixus-call-surface" : undefined}
        open={open}
        onClose={() => setOpen(false)}
        title="Histórico de chamadas"
        size="xl"
      >
        {content}
      </Modal>
    </>
  );
}
