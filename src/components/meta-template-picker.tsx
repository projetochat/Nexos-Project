import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { Modal } from "@/components/modal";
import { Button, Field, Input, Select } from "@/components/trixus-library";
import { metaApi, type MetaTemplate } from "@/lib/meta-api";
import {
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
export function MetaTemplatePicker({
  conversationId,
  connectionId,
  disabled,
  onSent,
}: {
  conversationId: string;
  connectionId: string;
  disabled: boolean;
  onSent: () => void;
}) {
  const [open, setOpen] = React.useState(false),
    [selected, setSelected] = React.useState(""),
    [values, setValues] = React.useState<string[]>([]),
    [more, setMore] = React.useState<MetaTemplate[]>([]),
    [cursor, setCursor] = React.useState<string | null>(null),
    [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState("");
  const requestId = React.useRef(crypto.randomUUID());
  const user = usePresentedSession((state) => state.user);
  const scope = JSON.stringify([
    moduleSessionQueryKey("chat"),
    user?.id,
    user?.empresaId,
    user?.permissions,
    user?.role,
  ]);
  const query = useQuery({
    queryKey: ["meta-templates", scope, connectionId],
    queryFn: () => metaApi.templates(connectionId),
    enabled: open,
  });
  React.useEffect(() => {
    setMore([]);
    setCursor(query.data?.after ?? null);
  }, [query.data]);
  React.useEffect(() => {
    setOpen(false);
    setSelected("");
    setValues([]);
    setMore([]);
    setError("");
    setBusy(false);
  }, [conversationId, scope]);
  const templates = [...(query.data?.templates ?? []), ...more],
    template = templates.find((t) => `${t.name}:${t.language}` === selected);
  async function run(action: (owned: () => void) => Promise<void>) {
    const owned = captureUnifiedSessionRequestGuard();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action(owned);
    } catch (e) {
      try {
        owned();
        setError(e instanceof Error ? e.message : "Não foi possível concluir o envio.");
      } catch {
        /* The owning request guard handles session invalidation. */
      }
    } finally {
      try {
        owned();
        setBusy(false);
      } catch {
        /* The owning request guard handles session invalidation. */
      }
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        title="Modelos aprovados pela Meta"
        aria-label="Modelos aprovados pela Meta"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <FileText className="h-4 w-4" />
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title="Modelo aprovado pela Meta"
        size="md"
        closeOnBackdrop={false}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={busy || disabled || !template}
              onClick={() =>
                void run(async (owned) => {
                  await metaApi.sendTemplate(conversationId, {
                    name: template!.name,
                    language: template!.language,
                    parameters: values,
                    clientMessageId: requestId.current,
                  });
                  owned();
                  setOpen(false);
                  requestId.current = crypto.randomUUID();
                  onSent();
                })
              }
            >
              Enviar modelo
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {query.isPending ? (
            <p>Carregando modelos...</p>
          ) : query.isError ? (
            <p role="alert">
              Não foi possível consultar os modelos.{" "}
              <Button onClick={() => query.refetch()}>Tentar novamente</Button>
            </p>
          ) : (
            <>
              <Field label="Modelo *">
                <Select
                  value={selected}
                  onChange={(e) => {
                    setSelected(e.target.value);
                    const model = templates.find(
                      (t) => `${t.name}:${t.language}` === e.target.value,
                    );
                    setValues(Array(model?.parameterCount ?? 0).fill(""));
                    requestId.current = crypto.randomUUID();
                  }}
                >
                  <option value="">Selecione</option>
                  {templates.map((t) => (
                    <option key={`${t.name}:${t.language}`} value={`${t.name}:${t.language}`}>
                      {t.name} · {t.language}
                    </option>
                  ))}
                </Select>
              </Field>
              {!templates.length && (
                <p>Nenhum modelo de texto aprovado compatível foi encontrado.</p>
              )}
              {cursor && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async (owned) => {
                      const page = await metaApi.templates(connectionId, cursor);
                      owned();
                      setMore((old) => [...old, ...page.templates]);
                      setCursor(page.after);
                    })
                  }
                >
                  Carregar mais modelos
                </Button>
              )}
              {template && (
                <p className="whitespace-pre-wrap rounded-xl bg-muted p-3 text-sm">
                  {template.body.replace(
                    /\{\{(\d+)\}\}/g,
                    (_, n) => values[Number(n) - 1] || `{{${n}}}`,
                  )}
                </p>
              )}
              {values.map((value, i) => (
                <Field key={i} label={`Variável ${i + 1} *`}>
                  <Input
                    value={value}
                    maxLength={1024}
                    disabled={busy}
                    onChange={(e) => {
                      setValues((old) => old.map((x, n) => (n === i ? e.target.value : x)));
                      requestId.current = crypto.randomUUID();
                    }}
                  />
                </Field>
              ))}
            </>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            São apresentados modelos aprovados com variáveis de texto no corpo. Cabeçalhos dinâmicos
            e modelos de mídia ainda não são suportados por este seletor.
          </p>
        </div>
      </Modal>
    </>
  );
}
