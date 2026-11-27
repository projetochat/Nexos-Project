import { GeralPage as ChatQueueSettings } from "@/routes/configuracoes.geral";
import {
  presentationSectionPatch,
  presentationSectionPayload,
  type ChatPresentationSection,
} from "@/lib/chat-presentation-sections";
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
  const [activeSection, setActiveSection] = React.useState<ChatPresentationSection>("filters");
  const dirtyFilters =
    !!baseline &&
    JSON.stringify(presentationSectionPatch(draft, "filters")) !==
      JSON.stringify(presentationSectionPatch(baseline.configuration, "filters"));
  const dirtyCards =
    !!baseline &&
    JSON.stringify(presentationSectionPatch(draft, "cards")) !==
      JSON.stringify(presentationSectionPatch(baseline.configuration, "cards"));
  const dirty = dirtyFilters || dirtyCards;
  const extraFields = (catalog.data ?? []).filter((field) => field.id !== "customerBranch");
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
      label: field.id.startsWith("additional:")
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
  React.useEffect(() => {
    const restored = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const user = usePresentedSession.getState().user;
      if (detail?.tenantId !== user?.empresaId || detail?.userId !== user?.id) return;
      const saved = client.getQueryData<ChatFilterSettings>(chatFilterConfigurationKey());
      if (saved) {
        setBaseline(saved);
        setDraft({ ...saved.configuration });
        setError("");
      }
    };
    window.addEventListener("trixus:chat-settings-restored", restored);
    return () => window.removeEventListener("trixus:chat-settings-restored", restored);
  }, [client]);
  const save = async (section: ChatPresentationSection, reset = false) => {
    if (!baseline || busy || (!reset && !(section === "filters" ? dirtyFilters : dirtyCards)))
      return;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    setBusy(true);
    setActiveSection(section);
    setError("");
    try {
      const saved = await saveChatFilterSettings(
        presentationSectionPayload(
          baseline.configuration,
          reset ? baseline.defaults : draft,
          section,
        ),
        baseline.revision,
      );
      assertCurrent();
      setBaseline(saved);
      setDraft((current) => ({
        ...current,
        ...presentationSectionPatch(saved.configuration, section),
      }));
      const queryKey = chatFilterConfigurationKey();
      client.setQueryData(queryKey, saved);
      await client.invalidateQueries({ queryKey, exact: true });
      assertCurrent();
      toast.success(
        reset
          ? settingsRestoredMessage(
              section === "filters" ? "Apresentação dos Filtros" : "Apresentação dos Cards",
            )
          : `${section === "filters" ? "Apresentação dos Filtros" : "Apresentação dos Cards"} atualizada.`,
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

  const footer = (section: ChatPresentationSection) => {
    const sectionDirty = section === "filters" ? dirtyFilters : dirtyCards;
    return (
      <div className="space-y-3 border-t border-border p-4">
        {error && activeSection === section && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="secondary"
            disabled={!baseline || busy}
            onClick={() => void save(section, true)}
          >
            <RotateCcw className="h-4 w-4" />
            Restaurar padrão
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {sectionDirty && (
              <span className="text-xs text-muted-foreground">Alterações não salvas</span>
            )}
            <Button
              aria-label={`Salvar ${section === "filters" ? "Apresentação dos Filtros" : "Apresentação dos Cards"}`}
              disabled={
                !sectionDirty ||
                busy ||
                (section === "filters" && (catalog.isPending || catalog.isError))
              }
              onClick={() => void save(section)}
            >
              <Save className="h-4 w-4" />
              {busy && activeSection === section ? "Salvando..." : registrationSaveLabel(true)}
            </Button>
          </div>
        </div>
      </div>
    );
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
    <div className="space-y-4">
      <Card padding={false}>
        <div className="space-y-1 border-b border-border p-4">
          <h2 className="text-base font-semibold">Apresentação dos Filtros</h2>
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
        <p className="p-4 text-xs text-muted-foreground">
          As filas de atendimento podem ser configuradas abaixo, em Filas do Chat. Ocultar um filtro
          não altera as permissões de acesso às conversas.
        </p>
        {footer("filters")}
      </Card>
      <Card padding={false}>
        <section aria-label="Apresentação dos Cards">
          <div className="space-y-1 p-4">
            <h2 className="text-base font-semibold">Apresentação dos Cards</h2>
            <p className="text-sm text-muted-foreground">
              Escolha os dados corporativos exibidos na lista de conversas do Chat.
            </p>
          </div>
          <div className="grid sm:grid-cols-2">
            {(
              [
                { id: "customer", label: "Cliente do Contato" },
                { id: "department", label: "Departamento do Contato" },
                { id: "profile", label: "Perfil do Contato" },
              ] as const
            ).map((field) => (
              <div
                key={field.id}
                className="flex items-center justify-between gap-3 border-b border-border p-4"
              >
                <span className="text-sm font-medium">{field.label}</span>
                <Switch
                  aria-label={`Exibir ${field.label} no card`}
                  checked={draft.cardFields?.[field.id] ?? true}
                  disabled={!baseline || busy}
                  onCheckedChange={(checked) =>
                    setDraft((value) => ({
                      ...value,
                      cardFields: {
                        customer: true,
                        department: true,
                        profile: true,
                        ...value.cardFields,
                        [field.id]: checked,
                      },
                    }))
                  }
                />
              </div>
            ))}
          </div>
        </section>
        {footer("cards")}
      </Card>
      <ChatQueueSettings />
    </div>
  );
}
