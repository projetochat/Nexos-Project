import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import { RotateCcw, Save } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button, Card } from "./ui-kit";
import { Switch } from "./ui/switch";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";
import {
  chatFilterConfigurationKey,
  useChatContactFilterCatalog,
  useChatFilterConfiguration,
} from "@/hooks/use-chat-filter-configuration";
import {
  CHAT_FILTER_DEFAULTS,
  CHAT_FILTER_FIELDS,
  saveChatFilterSettings,
  type ChatFilters,
  type ChatFilterSettings,
} from "@/lib/chat-filter-configuration";
import {
  captureUnifiedSessionRequestGuard,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
export function ChatFilterSettingsPage() {
  const user = usePresentedSession((s) => s.user);
  const entitlement = useTenantEntitlements();
  const modules = tenantModules(
    entitlement.data?.features,
    !!entitlement.data && !entitlement.isError,
  );
  if (!user?.permissions?.includes("chat.configure") || user.roleKey === "customer_portal")
    return <p role="status">Seu perfil não permite configurar os filtros do Chat.</p>;
  if (entitlement.isPending) return <p role="status">Carregando módulo...</p>;
  if (!modules.chat) return <p role="status">O módulo Chat não está disponível.</p>;
  return <ChatFilterEditor key={`${user.empresaId}:${user.id}`} />;
}
function ChatFilterEditor() {
  const catalog = useChatContactFilterCatalog();
  const query = useChatFilterConfiguration();
  const client = useQueryClient();
  const [baseline, setBaseline] = React.useState<ChatFilterSettings | null>(null);
  const [draft, setDraft] = React.useState<ChatFilters>({ ...CHAT_FILTER_DEFAULTS });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const dirty =
    !!baseline &&
    ((Object.keys(CHAT_FILTER_DEFAULTS) as (keyof typeof CHAT_FILTER_DEFAULTS)[]).some(
      (id) => draft[id] !== baseline.configuration[id],
    ) ||
      JSON.stringify([...(draft.contactFields ?? [])].sort()) !==
        JSON.stringify([...(baseline.configuration.contactFields ?? [])].sort()));
  const extraFields = catalog.data ?? [];
  const fields = [
    ...CHAT_FILTER_FIELDS.map((field) => ({
      ...field,
      label: field.id === "customers" ? "Cliente do Contato" : field.label,
      chosen:
        field.id === "instances"
          ? query.data?.instanceFilterPolicy?.required || draft.instances
          : draft[field.id],
      toggle: (checked: boolean) => setDraft((value) => ({ ...value, [field.id]: checked })),
    })),
    ...extraFields.map((field) => ({
      ...field,
      label:
        field.id === "customerBranch"
          ? "Filial do Contato"
          : field.id.startsWith("additional:")
            ? field.label.replace(/\s*\(adicional\)\s*$/i, "")
            : field.label,
      description: field.id.startsWith("additional:")
        ? "Campo adicional de lista do cadastro de Contatos."
        : "Campo de lista do cadastro de Contatos.",
      chosen: (draft.contactFields ?? []).includes(field.id),
      toggle: (checked: boolean) =>
        setDraft((value) => ({
          ...value,
          contactFields: checked
            ? [...(value.contactFields ?? []), field.id]
            : (value.contactFields ?? []).filter((id) => id !== field.id),
        })),
    })),
    ...(draft.contactFields ?? [])
      .filter((id) => !extraFields.some((field) => field.id === id))
      .map((id) => ({
        id,
        label: id.startsWith("additional:")
          ? "Campo adicional indisponível"
          : "Campo de contato indisponível",
        description: "Remova da seleção ou recarregue os campos.",
        chosen: true,
        toggle: () =>
          setDraft((value) => ({
            ...value,
            contactFields: (value.contactFields ?? []).filter((value) => value !== id),
          })),
      })),
  ];
  React.useEffect(() => {
    if (query.data && !dirty && !busy) {
      setBaseline(query.data);
      setDraft({ ...query.data.configuration });
    }
  }, [query.data, dirty, busy]);
  const save = async (reset = false) => {
    if (!baseline || busy || (!reset && !dirty)) return;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    setBusy(true);
    setError("");
    try {
      const saved = await saveChatFilterSettings(reset ? null : draft, baseline.revision);
      assertCurrent();
      setBaseline(saved);
      setDraft({ ...saved.configuration });
      const queryKey = chatFilterConfigurationKey();
      client.setQueryData(queryKey, saved);
      await client.invalidateQueries({ queryKey, exact: true });
      assertCurrent();
      toast.success(
        reset ? settingsRestoredMessage("Filtros do Chat") : "Filtros do Chat atualizados.",
      );
    } catch (cause) {
      try {
        assertCurrent();
        setError((cause as Error).message || "Não foi possível salvar.");
      } catch {
        /* Context changed: do not show another tenant's result. */
      }
    } finally {
      setBusy(false);
    }
  };

  if (query.isPending && !baseline) return <p role="status">Carregando filtros...</p>;
  if (query.isError && !baseline)
    return (
      <Card>
        <p role="alert">Não foi possível carregar os filtros do Chat.</p>
        <Button variant="secondary" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </Card>
    );
  return (
    <Card padding={false}>
      <div className="space-y-1 border-b border-border p-4">
        <h2 className="text-base font-semibold">Filtros do Chat</h2>
        <p className="text-sm text-muted-foreground">
          Esta configuração afeta o painel de filtros das telas Chat e Histórico de Conversas.
        </p>
      </div>
      {catalog.isError && (
        <p role="alert" className="p-4 text-sm text-destructive">
          Não foi possível carregar os campos de Contatos. Recarregue antes de salvar.
        </p>
      )}
      <section aria-label="Filtros disponíveis">
        <div className="grid sm:grid-cols-2">
          {fields.map((field) => (
            <div
              key={field.id}
              className="flex min-w-0 items-center justify-between gap-3 border-b border-border p-4"
            >
              <div>
                <p className="text-sm font-medium">{field.label}</p>
                <p className="text-xs text-muted-foreground">
                  {(
                    {
                      instances: "Habilitar Instância na lista de filtros.",
                      customers: "Habilitar Cliente do Contato na lista de filtros.",
                      contactDepartment: "Habilitar Departamento do Contato na lista de filtros.",
                      customerBranch: "Habilitar Filial do Contato na lista de filtros.",
                      tags: "Habilitar Etiquetas na lista de filtros.",
                    } as Record<string, string>
                  )[field.id] ?? field.description}
                </p>
              </div>
              <Switch
                aria-label={field.label}
                checked={field.chosen}
                disabled={
                  busy ||
                  catalog.isPending ||
                  catalog.isError ||
                  (field.id === "instances" && !!query.data?.instanceFilterPolicy?.locked)
                }
                onCheckedChange={(checked) => {
                  field.toggle(checked);
                }}
              />
            </div>
          ))}
        </div>
      </section>
      <div className="space-y-3 p-4">
        <p className="text-xs text-muted-foreground">
          As filas de atendimento continuam disponíveis em Filas do Chat. Ocultar um filtro não
          altera as permissões de acesso às conversas.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => void save(true)}>
            <RotateCcw className="h-4 w-4" />
            Restaurar padrão
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {dirty && <span className="text-xs text-muted-foreground">Alterações não salvas</span>}
            <Button
              disabled={!dirty || busy || catalog.isPending || catalog.isError}
              onClick={() => void save()}
            >
              <Save className="h-4 w-4" />
              {busy ? "Salvando..." : registrationSaveLabel(true)}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
