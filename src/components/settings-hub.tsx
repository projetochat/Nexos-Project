import { useCurrentScreenInSidebar } from "@/hooks/use-app-shell-navigation";
import { settingsTabState } from "@/lib/settings-tab-navigation";
import { RefreshContent } from "@/components/refresh-button";
import { useManualRefresh } from "@/hooks/use-manual-refresh";
import { useQueryClient } from "@tanstack/react-query";
import { GeneralSettingsRestore } from "@/components/general-settings-restore";
import { hubGroupIconColor } from "@/lib/hub-group-style";
import {
  navigationOriginState,
  pageNavigationOrigin,
  showHubReturn,
} from "@/lib/page-navigation-origin";
import { MenuConfiguration } from "@/components/app-shell";
import { useMenuLayout } from "@/hooks/use-menu-layout";
import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Settings,
  Building2,
  ShieldCheck,
  CaseSensitive,
  ListPlus,
  BookOpen,
  List,
  Hash,
  Plug,
  Braces,
  CreditCard,
  KeyRound,
  Activity,
  FileText,
  MessagesSquare,
  Ticket,
  Bell,
  DollarSign,
  ListChecks,
  ChevronRight,
  Search,
  ArrowLeft,
} from "lucide-react";
import { SearchInput } from "@/components/ui-kit";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";
import { settingsGroups } from "@/lib/settings-catalog";
const icons: Record<string, typeof Settings> = {
  settings: Settings,
  building: Building2,
  shield: ShieldCheck,
  text: CaseSensitive,
  fields: ListPlus,
  book: BookOpen,
  list: List,
  number: Hash,
  plug: Plug,
  braces: Braces,
  credit: CreditCard,
  dollar: DollarSign,
  key: KeyRound,
  activity: Activity,
  file: FileText,
  chat: MessagesSquare,
  ticket: Ticket,
  bell: Bell,
  "list-checks": ListChecks,
};
export function SettingsBackLink() {
  const inSidebar = useCurrentScreenInSidebar();
  const location = useRouterState({ select: (s) => s.location });
  if (
    !showHubReturn("settings", location.pathname, pageNavigationOrigin(location.state), inSidebar)
  )
    return null;
  return (
    <Link
      to="/configuracoes"
      className="mb-3 inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-primary"
    >
      <ArrowLeft className="h-4 w-4" />
      Todas as configurações
    </Link>
  );
}
export function SettingsHub() {
  const client = useQueryClient();
  const refresh = useManualRefresh();
  const user = usePresentedSession((state) => state.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const menu = useMenuLayout();
  const [query, setQuery] = React.useState("");
  const groups = settingsGroups(user, modules, query)
    .map((group) => ({
      ...group,
      entries: group.entries.filter((entry) => entry.id !== "menu" || menu.canConfigure),
    }))
    .filter((group) => group.entries.length);
  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
            <Settings className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Configurações</h1>
            <p data-screen-subtitle="description" className="mt-1 text-sm text-muted-foreground">
              Gerencie as configurações do seu negócio por módulo.
            </p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-start justify-end gap-2 xl:w-auto">
          {user?.id &&
            user.empresaId &&
            user.roleKey !== "customer_portal" &&
            user.permissions?.includes("settings.manage") && (
              <GeneralSettingsRestore
                user={{
                  id: user.id,
                  empresaId: user.empresaId,
                  roleKey: user.roleKey,
                  permissions: user.permissions,
                }}
                modules={modules}
                onRestored={() => refresh.run(() => client.invalidateQueries())}
                disabled={
                  entitlements.isPending || entitlements.isError || menu.isLoading || menu.isError
                }
              />
            )}
          <div className="relative w-full sm:w-80">
            <SearchInput
              ariaLabel="Buscar configuração"
              placeholder="Buscar configuração..."
              value={query}
              onChange={setQuery}
            />
          </div>
        </div>
      </div>
      <RefreshContent refreshing={refresh.refreshing}>
        {groups.map((group) => {
          const Icon = icons[group.icon];
          return (
            <section key={group.id} aria-labelledby={`settings-${group.id}`} className="space-y-3">
              <div className="grid grid-cols-[1.25rem_1fr] items-center gap-x-3 gap-y-1 border-b-2 border-primary/20 px-1 py-3">
                <Icon className={`h-5 w-5 ${hubGroupIconColor(group.id)}`} />
                <h2
                  id={`settings-${group.id}`}
                  className="text-lg font-semibold tracking-tight sm:text-xl"
                >
                  {group.title}
                </h2>
                <p
                  data-screen-subtitle="description"
                  className="col-start-2 text-xs text-muted-foreground"
                >
                  {group.description}
                </p>
              </div>
              <div className="grid gap-2 md:grid-cols-3 2xl:grid-cols-4">
                {group.entries.map((entry) => {
                  const EntryIcon = icons[entry.icon];
                  return (
                    <Link
                      data-ui-card
                      key={entry.id}
                      to={entry.to}
                      state={(previous) =>
                        settingsTabState(
                          entry.to,
                          entry.search?.tab ?? "",
                        )(navigationOriginState("settings")(previous))
                      }
                      search={{}}
                      className="group flex min-h-[4.75rem] min-w-0 items-center gap-3 rounded-lg border border-border bg-surface-1 px-4 py-2.5 transition hover:border-primary/30 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {entry.icon === "text" ? (
                        <span
                          aria-hidden="true"
                          className="flex h-4 w-4 shrink-0 items-center justify-center font-sans text-xs font-medium leading-none"
                        >
                          Aa
                        </span>
                      ) : (
                        <EntryIcon className="h-4 w-4 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="break-words text-sm font-medium">{entry.title}</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">{entry.description}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
        {!groups.length && (
          <p role="status" className="text-sm text-muted-foreground">
            {query
              ? "Nenhuma configuração encontrada."
              : "Seu perfil não possui configurações disponíveis."}
          </p>
        )}
      </RefreshContent>
    </div>
  );
}
