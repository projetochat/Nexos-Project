import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Info, Save } from "lucide-react";
import { toast } from "sonner";
import { Button, Card } from "./ui-kit";
import { Switch } from "./ui/switch";
import {
  chatFilterConfigurationKey,
  useChatFilterConfiguration,
} from "@/hooks/use-chat-filter-configuration";
import { saveChatFilterSettings, type ChatFilterSettings } from "@/lib/chat-filter-configuration";
import {
  captureUnifiedSessionRequestGuard,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";

export function ChatParametersSettingsPage() {
  const user = usePresentedSession((state) => state.user);
  const entitlement = useTenantEntitlements();
  const modules = tenantModules(
    entitlement.data?.features,
    Boolean(entitlement.data) && !entitlement.isError,
  );
  if (!user?.permissions?.includes("chat.configure") || user.roleKey === "customer_portal") {
    return <p role="status">Seu perfil não permite configurar a impressão do Chat.</p>;
  }
  if (entitlement.isPending) return <p role="status">Carregando módulo...</p>;
  if (!modules.chat) return <p role="status">O módulo Chat não está disponível.</p>;
  return <ChatPrintSettingsEditor key={`${user.empresaId}:${user.id}`} />;
}

function ChatPrintSettingsEditor() {
  const query = useChatFilterConfiguration();
  const client = useQueryClient();
  const [baseline, setBaseline] = React.useState<ChatFilterSettings | null>(null);
  const [printLogs, setPrintLogs] = React.useState(false);
  const [printCorporateData, setPrintCorporateData] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const dirty =
    !!baseline &&
    (printLogs !== (baseline.configuration.printLogs === true) ||
      printCorporateData !== (baseline.configuration.printCorporateData === true));
  React.useEffect(() => {
    if (!query.data || dirty || busy) return;
    setBaseline(query.data);
    setPrintLogs(query.data.configuration.printLogs === true);
    setPrintCorporateData(query.data.configuration.printCorporateData === true);
  }, [query.data, dirty, busy]);

  React.useEffect(() => {
    const restored = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const user = usePresentedSession.getState().user;
      if (detail?.tenantId !== user?.empresaId || detail?.userId !== user?.id) return;
      const saved = client.getQueryData<ChatFilterSettings>(chatFilterConfigurationKey());
      if (saved) {
        setBaseline(saved);
        setPrintLogs(saved.configuration.printLogs === true);
        setPrintCorporateData(saved.configuration.printCorporateData === true);
        setError("");
      }
    };
    window.addEventListener("trixus:chat-settings-restored", restored);
    return () => window.removeEventListener("trixus:chat-settings-restored", restored);
  }, [client]);
  const save = async () => {
    if (!baseline || !dirty || busy) return;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    setBusy(true);
    setError("");
    try {
      const saved = await saveChatFilterSettings(
        { ...baseline.configuration, printLogs, printCorporateData },
        baseline.revision,
      );
      assertCurrent();
      setBaseline(saved);
      setPrintLogs(saved.configuration.printLogs === true);
      setPrintCorporateData(saved.configuration.printCorporateData === true);
      client.setQueryData(chatFilterConfigurationKey(), saved);
      await client.invalidateQueries({ queryKey: chatFilterConfigurationKey(), exact: true });
      assertCurrent();
      toast.success("Configuração de impressão salva.");
    } catch (cause) {
      try {
        assertCurrent();
        setError((cause as Error).message || "Não foi possível salvar a configuração.");
      } catch {
        // A sessão mudou durante a gravação; não mostrar resultado de outro contexto.
      }
    } finally {
      setBusy(false);
    }
  };

  if (query.isPending && !baseline)
    return <p role="status">Carregando configuração de impressão...</p>;
  if (query.isError && !baseline) {
    return (
      <Card>
        <p role="alert">Não foi possível carregar a configuração de impressão.</p>
        <Button variant="secondary" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </Card>
    );
  }

  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">Impressão de Conversas</h2>
      <Card>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold">Impressão de Logs</h3>
            <p className="text-sm text-muted-foreground">
              Defina se os registros de sistema aparecem no PDF gerado em “Imprimir Conversa”.
            </p>
          </div>
          <Switch
            aria-label="Imprimir logs na impressão de conversa"
            checked={printLogs}
            disabled={!baseline || busy}
            onCheckedChange={(checked) => {
              setPrintLogs(checked);
              setError("");
            }}
          />
        </div>
        <div
          role="note"
          className="mt-4 flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {printLogs
              ? "Os logs do sistema serão incluídos junto às mensagens."
              : "Desligado por padrão: os logs do sistema ficam ocultos na impressão."}
          </span>
        </div>
        <div className="mt-4 flex items-center justify-between gap-4 border-t border-border pt-4">
          <label htmlFor="print-corporate-data" className="text-base font-semibold">
            Imprimir dados corporativo
          </label>
          <Switch
            id="print-corporate-data"
            aria-label="Imprimir dados corporativo"
            checked={printCorporateData}
            disabled={!baseline || busy}
            onCheckedChange={(checked) => {
              setPrintCorporateData(checked);
              setError("");
            }}
          />
        </div>
        <div
          role="note"
          className="mt-4 flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Quando ativado, os dados corporativos preenchidos no contato serão incluídos no
            cabeçalho da impressão. Desligado por padrão.
          </span>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-4 flex items-center justify-end gap-3 border-t border-border pt-4">
          {dirty && <span className="text-xs text-muted-foreground">Alterações não salvas</span>}
          <Button disabled={!dirty || busy} onClick={() => void save()}>
            <Save className="h-4 w-4" />
            {busy ? "Salvando..." : "Salvar alterações"}
          </Button>
        </div>
      </Card>
    </section>
  );
}
