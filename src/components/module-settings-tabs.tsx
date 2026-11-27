import { ModuleSettingsRestore } from "./module-settings-restore";
import { selectedSettingsTab, settingsTabState } from "@/lib/settings-tab-navigation";
import { ModuleSettingsActionsTarget } from "./module-settings-actions";
import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { settingsDestination, SETTINGS_SECTIONS } from "@/lib/settings-route-context";
import { AppShell, PageContainer } from "./app-shell";
import { SectionHeader } from "./ui-kit";
import { SettingsBackLink } from "./settings-hub";
import { settingsGroups } from "@/lib/settings-catalog";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
type Module = "chat" | "tickets" | "telemetry" | "subscriptions";
const title: Record<Module, string> = {
  chat: "Chat",
  tickets: "Chamados",
  telemetry: "Telemetria",
  subscriptions: "Assinaturas",
};
const contents: Record<string, React.LazyExoticComponent<React.ComponentType>> = {
  waiting: React.lazy(() =>
    import("./chat-waiting-settings").then((m) => ({ default: m.ChatWaitingSettingsPage })),
  ),
  "chat-filters": React.lazy(() =>
    import("./chat-filter-settings").then((m) => ({ default: m.ChatFilterSettingsPage })),
  ),
  "chat-parameters": React.lazy(() =>
    import("./chat-parameters-settings").then((m) => ({ default: m.ChatParametersSettingsPage })),
  ),
  "chat-numbering": React.lazy(() =>
    import("@/routes/configuracoes.controle-numeracao").then((m) => ({
      default: () => <m.ControleNumeracaoPage module="CHAT" />,
    })),
  ),
  notifications: React.lazy(() =>
    import("./task-management/notification-settings-page").then((m) => ({
      default: m.NotificationSettingsPage,
    })),
  ),
  channels: React.lazy(() =>
    import("@/routes/configuracoes.integracoes").then((m) => ({ default: m.IntegracoesSettings })),
  ),
  "ticket-numbering": React.lazy(() =>
    import("@/routes/configuracoes.controle-numeracao").then((m) => ({
      default: () => <m.ControleNumeracaoPage module="TICKET" />,
    })),
  ),
  "telemetry-integrations": React.lazy(() =>
    import("@/modules/telemetry/resources").then((m) => ({
      default: () => <m.TelemetryResources kind="integrations" embedded />,
    })),
  ),
  "telemetry-events": React.lazy(() =>
    import("@/modules/telemetry/resources").then((m) => ({
      default: () => <m.TelemetryResources kind="rules" embedded />,
    })),
  ),
  platform: React.lazy(() =>
    import("@/routes/admin.configuracoes").then((m) => ({ default: m.PlatformSettingsContent })),
  ),
  licencas: React.lazy(() =>
    import("@/routes/admin.licencas").then((m) => ({ default: m.LicencasSettingsContent })),
  ),
  monitoramento: React.lazy(() =>
    import("@/routes/admin.monitoramento").then((m) => ({
      default: m.MonitoramentoSettingsContent,
    })),
  ),
  log: React.lazy(() =>
    import("@/routes/admin.logs").then((m) => ({ default: m.LogsSettingsContent })),
  ),
  auditoria: React.lazy(() =>
    import("@/routes/admin.auditoria").then((m) => ({ default: m.AuditoriaSettingsContent })),
  ),
};
export function ModuleSettingsTabs({
  module,
  active,
  standalone = false,
}: {
  module: Module;
  active: string;
  standalone?: boolean;
}) {
  const location = useRouterState({ select: (s) => s.location });
  const selected =
    location.pathname === SETTINGS_SECTIONS[module].path && selectedSettingsTab(location);
  const content = (
    <ModuleSettingsContent
      module={module}
      active={
        module === "chat" && (selected || active) === "queues" ? "chat-filters" : selected || active
      }
    />
  );
  return standalone ? (
    <AppShell>
      <PageContainer>
        <SettingsBackLink />
        {content}
      </PageContainer>
    </AppShell>
  ) : (
    content
  );
}
function ModuleSettingsContent({ module, active }: { module: Module; active: string }) {
  const [actionsTarget, setActionsTarget] = React.useState<HTMLDivElement | null>(null);
  const user = usePresentedSession((s) => s.user);
  const entitlement = useTenantEntitlements();
  const modules = tenantModules(
    entitlement.data?.features,
    !!entitlement.data && !entitlement.isError,
  );
  const entries = settingsGroups(user, modules).find((group) => group.id === module)?.entries ?? [];
  const order: Record<string, number> = { "telemetry-events": 0, "telemetry-integrations": 1 };
  const tabs =
    module === "telemetry"
      ? [...entries].sort((a, b) => (order[a.id] ?? 2) - (order[b.id] ?? 2))
      : entries;
  const allowed = tabs.some((tab) => tab.id === active);
  const Content = contents[active];
  return (
    <ModuleSettingsActionsTarget.Provider
      value={module === "telemetry" ? actionsTarget : undefined}
    >
      <div className="min-w-0 space-y-3">
        <SectionHeader
          title={title[module]}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <ModuleSettingsRestore scope={module} />
              {module === "telemetry" && allowed && modules[module] && (
                <div ref={setActionsTarget} className="flex flex-wrap items-center gap-2" />
              )}
            </div>
          }
        />
        {entitlement.isPending ? (
          <p role="status">Carregando configurações...</p>
        ) : !modules[module] ? (
          <p role="status">Este módulo não está liberado para a sua empresa.</p>
        ) : (
          <>
            <nav
              role="tablist"
              aria-label={`Configurações de ${title[module]}`}
              className="flex min-w-0 flex-wrap gap-x-1 border-b border-border text-sm"
            >
              {tabs.map((tab) => (
                <Link
                  key={tab.id}
                  to={settingsDestination(module, tab.id).to}
                  search={{}}
                  state={settingsTabState(SETTINGS_SECTIONS[module].path, tab.id)}
                  role="tab"
                  aria-selected={tab.id === active}
                  aria-controls={`module-panel-${module}-${tab.id}`}
                  id={`module-tab-${module}-${tab.id}`}
                  aria-current={tab.id === active ? "page" : undefined}
                  className={`max-w-full border-b-2 px-3 py-3 transition ${tab.id === active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                >
                  {module === "telemetry" && tab.id === "telemetry-integrations"
                    ? "Integrações"
                    : module === "telemetry" && tab.id === "telemetry-events"
                      ? "Eventos"
                      : tab.title}
                </Link>
              ))}
            </nav>
            <section
              role="tabpanel"
              id={`module-panel-${module}-${active}`}
              aria-labelledby={allowed ? `module-tab-${module}-${active}` : undefined}
              className="min-w-0"
            >
              {allowed && Content ? (
                <React.Suspense fallback={<p role="status">Carregando configuração...</p>}>
                  <Content />
                </React.Suspense>
              ) : (
                <p role="status">Seu perfil não possui acesso a estas configurações.</p>
              )}
            </section>
          </>
        )}
      </div>
    </ModuleSettingsActionsTarget.Provider>
  );
}
