import { useMobileVisualViewport } from "@/hooks/use-mobile-visual-viewport";
import {selectedSettingsTab} from "@/lib/settings-tab-navigation";
import { UserGroupIcon } from "./user-group-icon";
import {effectiveMenuEditorLayout} from '@/lib/menu-layout';
import {settingsTabLabel,SETTINGS_SECTIONS} from '@/lib/settings-route-context';
import { useSidebarHoverPreference } from "@/lib/sidebar-hover-preference";
import { SHELL_COLUMN_CLASS, SHELL_SCROLL_CONTENT_CLASS, SHELL_FULL_CONTENT_CLASS } from "./trixus-library/shell-layout";
import { useAdaptiveAlertIcons } from "@/hooks/use-adaptive-alert-icons";
import {navigationOriginState,pageNavigationOrigin,showHubReturn} from "@/lib/page-navigation-origin";
import {PAGE_WIDTH_CLASS,PAGE_VERTICAL_CLASS} from "@/lib/page-layout";
import {sharedRegistrationSourcePath} from "@/lib/registration-route-paths";
import { hasSingleRegistrationModule, singleModuleRegistrationMenu } from "@/lib/single-module-registration-menu";
import { registrationGroupsWithMenuFallback } from "@/lib/menu-registration-fallback";
import { MenuSettings } from "./menu-settings";
import { useMenuLayout } from "@/hooks/use-menu-layout";
import { applyMenuLayout } from "@/lib/menu-layout";
import { isChatOnlyTenant, registrationGroups } from "@/lib/registration-catalog";
import { capturePresentedSessionUpdater, usePresentedSession } from "@/lib/unified-session-runtime";
import { menuItemId } from "@/lib/menu-item-id";
import type { RegistrationEntry } from "@/lib/registration-catalog";
import { registrationIcons } from "./registration-icons";
import {ChatWaitingAlerts} from "./chat-waiting-alerts";
import { TaskAlerts } from "@/components/task-alerts";
import { displayDateTime } from "@/lib/format";
import * as React from "react";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  ArrowLeft,
  ChartNoAxesCombined,
  ClipboardPen,
  Car,
  Plug,
  ListChecks,
  Database,
  Users,
  UserPlus,
  Megaphone,
  Settings,
  CircleQuestionMark,
  Bell,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Moon,
  Sun,
  LogOut,
  Menu,
  X,
  Zap,
  Bot,
  Sparkles,
  History,
  Ticket,
  MessagesSquare,
  Building2,
  Package,
  CreditCard,
  DollarSign,
  Layers3,
  Network,
  User,
  CalendarClock,
} from "lucide-react";
import { LogoMark, Avatar, Badge, CloseButton } from "./ui-kit";
import { OfflineBanner, TopProgress } from "./feedback";
import { useTheme } from "./theme-context";
import {
  canAccessSessionRoute,
  canAccessTenantRoute,
  CUSTOMER_PORTAL_DASHBOARD_PATH,
  CUSTOMER_PORTAL_TICKETS_PATH,
  homeForSession,
  isChatOnlyTenantRoute,
  useSession,
  ROLE_META,
  signOut,
} from "@/lib/session";
import {
  organizationApi,
  conversationApi,
  notificationApi,
  readStoredHandoffImpersonation,
  stopHandoffImpersonation,
  stopStoredPlatformImpersonation,
  getTrixusAccessToken,
  TrixusApiError,
} from "@/lib/trixus-api";
import { currentAppSurface, platformAppOrigin } from "@/lib/app-surface";
import { onRealtimeEvent } from "@/lib/realtime/client";
import { useInstanceAccessUpdates } from "@/lib/realtime/hooks";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { toast } from "sonner";
import { hasCentralAccess, isCentralRoute, canAccessCentralRoute } from "@/lib/central-module";
import { TenantOnboardingBoundary } from "./tenant-onboarding-boundary";

/* ============================================================
   Trixus · App Shell (Painel Administrativo da Empresa)
   Sidebar refinada: rail colapsado 56px, tooltips, trigger no
   topbar, persistência em localStorage e menu de perfil.
   ============================================================ */

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  search?: RegistrationEntry["search"];
};

// Itens exibidos no topo da sidebar (sem agrupador).
const topNav: NavItem[] = [{ to: "/", label: "Dashboards", icon: LayoutDashboard }];

// Navegação universal do tenant, filtrada exclusivamente pelas permissões do perfil.
const adminGroups: { title: string; items: NavItem[] }[] = [
  {
    title: "Chat",
    items: [
      { to: "/chat", label: "Chat", icon: MessagesSquare },
      { to: "/cadastros/contatos", label: "Contatos", icon: UserPlus },
      { to: "/cadastros/gerenciar-grupos", label: "Gerenciar Grupos", icon: UserGroupIcon },
      { to: "/chat/historico-conversas", label: "Histórico de Conversas", icon: History },
      { to: "/chat/campanhas", label: "Campanhas", icon: Megaphone },
      { to: "/chat/agendamentos", label: "Agendamentos", icon: CalendarClock },
    ],
  },
  { title: "Chamados", items: [{ to: "/chamados", label: "Chamados", icon: Ticket }, {to:"/chamados/clientes",label:"Clientes",icon:Building2}, {to:"/chamados/agente-ia",label:"Agente de IA",icon:Sparkles}] },
  {
    title: "Assinaturas",
    items: [
      { to: "/assinaturas/clientes", label: "Clientes", icon: Building2 },
      { to: "/cadastros/assinaturas-produtos", label: "Produtos", icon: Package },
      { to: "/assinaturas/planos", label: "Planos", icon: ClipboardPen },
      { to: "/assinaturas", label: "Assinaturas", icon: CreditCard },
      { to: "/assinaturas/financeiro", label: "Financeiro", icon: DollarSign },
      { to: "/assinaturas/tenants", label: "Tenant", icon: Layers3 },
    ],
  },
  {
    title: "Telemetria",
    items: [
      { to: "/telemetria", label: "Central de Alertas", icon: Bell },
      { to: "/telemetria/clientes", label: "Clientes", icon: Building2 },
      { to: "/telemetria/veiculos", label: "Veículos", icon: Car },
      { to: "/configuracoes/eventos-telemetria", label: "Eventos", icon: ListChecks },
      { to: "/configuracoes/integracoes-telemetria", label: "Integrações", icon: Plug },
      { to: "/telemetria/relatorios", label: "Relatórios", icon: ChartNoAxesCombined },
    ],
  },
];

const customerPortalGroups: { title: string; items: NavItem[] }[] = [
  {
    title: "Portal do Cliente",
    items: [
      { to: CUSTOMER_PORTAL_DASHBOARD_PATH, label: "Dashboard", icon: LayoutDashboard },
      { to: CUSTOMER_PORTAL_TICKETS_PATH, label: "Chamados", icon: Ticket },
    ],
  },
];

function canSeeNavItem(
  item: NavItem,
  permissions?: string[],
  modules?: Parameters<typeof canAccessTenantRoute>[2],
) {
  return item.to === "/admin"
    ? hasCentralAccess(permissions)
    : canAccessTenantRoute(item.to, permissions, modules);
}

function filterAdminGroupsByPermissions(
  groups: { title: string; items: NavItem[] }[],
  permissions?: string[],
  modules?: Partial<
    Record<"chat" | "campaigns" | "tickets" | "subscriptions" | "telemetry", boolean>
  >,
) {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (group.title === "Chat" && item.to === "/cadastros/contatos" && !modules?.chat) return false;
        return isCentralRoute(item.to)
          ? canAccessCentralRoute(item.to, permissions)
          : canAccessTenantRoute(item.to, permissions, modules);
      }),
    }))
    .filter((group) => group.items.length > 0);
}

function registrationMenuItems(
  groups: { title: string; items: NavItem[] }[],
  permissions: readonly string[] | undefined,
  modules: Parameters<typeof registrationGroups>[1],
) {
  const items = groups.flatMap((group) => group.items);
  for (const group of registrationGroups(permissions, modules))
    for (const entry of group.entries) {
      if (!items.some((item) => menuItemId(item) === menuItemId(entry)))
        items.push({
          to: entry.to,
          search: entry.search,
          label: entry.title,
          icon: entry.to === "/cadastros/contatos" ? UserPlus : registrationIcons[entry.icon] ?? Database,
        });
    }
  return items;
}
function useConfiguredAdminGroups(
  groups: { title: string; items: NavItem[] }[],
  permissions: readonly string[] | undefined,
  modules: Parameters<typeof registrationGroups>[1],
  isCustomerPortal: boolean,
) {
  const { layout } = useMenuLayout();
  return effectiveAdminMenu(groups,permissions,modules,isCustomerPortal,layout);
}
function effectiveAdminMenu(
  groups: {title:string;items:NavItem[]}[],
  permissions:readonly string[]|undefined,
  modules:Parameters<typeof registrationGroups>[1],
  isCustomerPortal:boolean,
  layout:Parameters<typeof applyMenuLayout>[2],
){
  if (isCustomerPortal) return groups;
  const configured = applyMenuLayout(
    groups,
    registrationMenuItems(groups, permissions, modules),
    layout,
  );
  const registrations = registrationGroups(permissions, modules).flatMap((group) =>
    group.entries.map((entry) => ({
      to: entry.to,
      search: entry.search,
      label: entry.title,
      icon: entry.to === "/cadastros/contatos" ? UserPlus : registrationIcons[entry.icon] ?? Database,
    })),
  );
  return (hasCentralAccess(permissions)?configured:singleModuleRegistrationMenu(configured, modules ?? {}, registrations))
    .map(group=>({...group,items:group.items.filter(item=>item.to!=="/cadastros" && !(item.to==="/cadastros/clientes" && isChatOnlyTenant(modules ?? {}, permissions)))}))
    .map(group=>({...group,items:group.items.map(item=>item.to==="/cadastros/atendentes" && isChatOnlyTenant(modules ?? {}, permissions)?{...item,label:"Atendentes"}:item)}))
    .filter(group=>group.items.length>0)
    .sort((a,b)=>{ const rank=(title:string)=>title.toLocaleLowerCase("pt-BR")==="conexões"?3:title.toLocaleLowerCase("pt-BR")==="cadastros"?2:title.toLocaleLowerCase("pt-BR")==="assinaturas"?1:0; return rank(a.title)-rank(b.title); });
}
export function MenuConfiguration({tile=false,inline=false}:{tile?:boolean;inline?:boolean}={}) {
  const user = useSession((s) => s.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(entitlements.data?.features, entitlements.isSuccess);
  const preferences = useMenuLayout();
  if (entitlements.isPending) return <p role="status">Carregando configuração de menu...</p>;
  if (entitlements.isError) return <p role="status">Não foi possível carregar os módulos da empresa.</p>;
  if (!user || user.roleKey === "customer_portal" || !preferences.canConfigure) return null;
  if(preferences.scope!==JSON.stringify([user.empresaId,user.id]))return <p role="status">Carregando o menu da empresa atual...</p>;
  const groups = filterAdminGroupsByPermissions(adminGroups, user.permissions, modules);
  const originalGroups=effectiveAdminMenu(groups,user.permissions,modules,false,null);
  const editorGroups=effectiveAdminMenu(groups,user.permissions,modules,false,preferences.layout);
  const projectedLayout=effectiveMenuEditorLayout(preferences.layout,editorGroups);
  return (
    <MenuSettings key={JSON.stringify(editorGroups.map(group=>[group.title,group.items.map(menuItemId)]))} tile={tile} inline={inline}
      defaults={originalGroups}
      items={registrationMenuItems(groups, user.permissions, modules)}
      {...preferences}
      layout={projectedLayout}
      previewGroups={draft=>effectiveAdminMenu(groups,user.permissions,modules,false,draft)}
    />
  );
}

export function useRegistrationGroupsWithMenuFallback(query: string) {
  const user = usePresentedSession((s) => s.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(entitlements.data?.features, entitlements.isSuccess);
  const { layout } = useMenuLayout();
  const authorizedMenu =
    user?.roleKey === "customer_portal"
      ? []
      : filterAdminGroupsByPermissions(adminGroups, user?.permissions, modules);
  return registrationGroupsWithMenuFallback(
    registrationGroups(user?.permissions, modules),
    authorizedMenu,
    layout,
    query,
  );
}

function settingsNav(permissions?: string[], modules?: Parameters<typeof registrationGroups>[1]): NavItem[] {
  return [
    ...(!hasSingleRegistrationModule(modules ?? {}) ? [{to:"/cadastros",label:"Cadastros",icon:Database}] : []),
    {
      to: "/configuracoes",
      label: "Configurações",
      icon: Settings,
    },
  ];
}

/* ---------- Breadcrumb labels ---------- */
const LABELS: Record<string, string> = {
  "empresas-financeiro": "Empresa · Financeiro",
  "integracoes-telemetria": "Integrações de Telemetria",
  "eventos-telemetria": "Eventos de Telemetria",
  "grupos-whatsapp": "Gerenciar Grupos",
  "gerenciar-grupos": "Gerenciar Grupos",
  "controle-numeracao-chat":"Numeração do Chat",
  "controle-numeracao-chamados":"Numeração de Chamados",
  "dicionario-elementos":"Dicionário de Elementos",
  "assinaturas-produtos":"Produtos",
  "assinaturas-planos":"Planos",
  "assinaturas-contratos":"Contratos",
  "assinaturas-faturas":"Faturas",
  "": "Dashboard",
  "dashboard-admin": "Dashboard Admin",
  "dashboard-chat": "Dashboard Chat",
  "dashboard-chamados": "Dashboard Chamados",
  "dashboard-telemetria": "Dashboard Telemetria",
  telemetria: "Gestão de Telemetria",
  veiculos: "Veículos",
  eventos: "Eventos",
  "dashboard-assinaturas": "Dashboard Assinaturas",
  admin: "Central",
  cadastros: "Cadastros",
  "campos-adicionais": "Campos Adicionais",
  "padrao-cadastros": "Padrão de Cadastros",
  tenants: "Tenant",
  "controle-tenants": "Controle de Tenants",
  produtos: "Produtos",
  planos: "Planos",
  assinaturas: "Assinaturas",
  financeiro: "Financeiro",
  chat: "Chat",
  "historico-conversas": "Histórico de Conversas",
  "fluxo-bot": "Fluxo de Bot",
  inbox: "Inbox",
  clientes: "Clientes",
  contatos: "Contatos",
  empresas: "Empresas",
  atendentes: "Usuários/Atendentes",
  departamentos: "Departamentos",
  etiquetas: "Etiquetas",
  agendamentos: "Agendamentos",
  campanhas: "Campanhas",
  historico: "Histórico de Conversas",
  "mensagens-rapidas": "Mensagens Rápidas",
  relatorios: "Relatórios",
  bi: "BI",
  configuracoes: "Configurações",
  perfil: "Perfil",
  perfis: "Perfil de Acesso",
  "perfis-acesso": "Perfis de Acesso",
  instancias: "Instâncias",
  grupos: "Gerenciar Grupos",
  ajuda: "Central de Ajuda",
  geral: "Filas do Chat",
  filas: "Filas de atendimento",

  chatbot: "Fluxo de Bot",
  automacoes: "Automações",
  "agente-ia": "Agente de IA",
  empresa: "Empresa",
  usuarios: "Usuários",
  permissoes: "Permissões",
  mensagens: "Mensagens automáticas",
  integracoes: "Integrações",
  seguranca: "Segurança",
  chamados: "Chamados",
};

function useBreadcrumbs() {
  const entitlements = useTenantEntitlements();
  const permissions = useSession((state) => state.user?.permissions);
  const attendantOnly = isChatOnlyTenant(tenantModules(entitlements.data?.features, entitlements.isSuccess), permissions);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const settingsLocation = useRouterState({select:s=>s.location});
  const settingsSearch = {tab:selectedSettingsTab(settingsLocation)};
  const roleKey = useSession((state) => state.user?.roleKey);
  const portalAccessProfile = useSession((state) => state.user?.portalAccessProfile);
  const parts = pathname.split("/").filter(Boolean);
  const conversationIndex =
    parts[0] === "chat" &&
    parts.length === 2 &&
    ![
      "inbox",
      "filas",
      "historico-conversas",
      "grupos",
      "etiquetas",
      "mensagens-rapidas",
      "agendamentos",
      "campanhas",
      "instancias",
      "fluxo-bot",
      "automacoes",
    ].includes(parts[1])
      ? 1
      : parts[0] === "inbox"
        ? 1
        : -1;
  const conversationId =
    conversationIndex >= 0 && parts.length === conversationIndex + 1
      ? parts[conversationIndex]
      : null;
  const conversation = useQuery({
    queryKey: ["trixus", "conversations", conversationId],
    queryFn: () => conversationApi.get(conversationId!),
    enabled: !!conversationId,
    retry: (failureCount, error) =>
      !(error instanceof TrixusApiError && error.status === 404) && failureCount < 3,
  });
  const crumbs = [
    { href: homeForSession(roleKey, undefined, undefined, portalAccessProfile), label: "Trixus" },
  ];
  let acc = "";
  for (const [index, part] of parts.entries()) {
    acc += "/" + part;
    const isConversation = index === conversationIndex;
    const contactName = conversation.data?.contact?.nome?.trim();
    const conversationLabel = contactName
      ? contactName
      : conversation.isPending
        ? "Carregando conversa…"
        : conversation.isError
          ? "Conversa indisponível"
          : "Contato";
    crumbs.push({
      href: acc,
      label: acc===pathname&&settingsTabLabel(pathname,settingsSearch.tab)?settingsTabLabel(pathname,settingsSearch.tab)!:isConversation ? conversationLabel : (part === "atendentes" && attendantOnly ? "Atendentes" : LABELS[part] ?? decodeURIComponent(part)),
    });
  }
  return crumbs;
}

/* ---------- Sidebar state ---------- */
function useSidebarState() {
  const userId = useSession((s) => s.user?.id);
  const keepSidebarCollapsed = useSession((s) => s.user?.keepSidebarCollapsed ?? false);
  const savingF7Preference = React.useRef(false);
  const [collapsed, setCollapsed] = React.useState(() => keepSidebarCollapsed);
  const sidebarPreferenceKey = `${userId ?? "anonymous"}:${keepSidebarCollapsed ? "1" : "0"}`;
  const lastSidebarPreferenceRef = React.useRef(sidebarPreferenceKey);
  React.useEffect(() => {
    if (lastSidebarPreferenceRef.current === sidebarPreferenceKey) return;
    lastSidebarPreferenceRef.current = sidebarPreferenceKey;
    const next = keepSidebarCollapsed;
    document.documentElement.dataset.sidebarCollapsed = next ? "1" : "0";
    setCollapsed(next);
  }, [keepSidebarCollapsed, sidebarPreferenceKey]);
  const persist = React.useCallback((next: boolean) => {
    document.documentElement.dataset.sidebarCollapsed = next ? "1" : "0";
  }, []);
  const toggle = React.useCallback(() => {
    setCollapsed((v) => {
      const next = !v;
      persist(next);
      return next;
    });
  }, [persist]);
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F7" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (e.repeat || savingF7Preference.current || !userId) return;
        savingF7Preference.current = true;
        const updateSession = capturePresentedSessionUpdater();
        void organizationApi.updateMyProfile({ keepSidebarCollapsed: !keepSidebarCollapsed })
          .then((updated) => updateSession((state) => ({
            user: state.user ? { ...state.user, keepSidebarCollapsed: updated.user.keepSidebarCollapsed ?? !keepSidebarCollapsed } : state.user,
          })))
          .catch((error) => toast.error((error as Error).message || "Não foi possível atualizar a preferência do menu."))
          .finally(() => { savingF7Preference.current = false; });
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, userId, keepSidebarCollapsed]);
  return { collapsed, toggle };
}

/* ---------- Sidebar item ---------- */
function NavLink({ item, collapsed, fixedIcons = false }: { item: NavItem; collapsed: boolean; fixedIcons?:boolean }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      state={navigationOriginState("sidebar")}
      search={item.search}
      activeOptions={{ exact: true }}
      title={collapsed ? item.label : undefined}
      data-sidebar-fixed-icon={fixedIcons || undefined}
      className={`group relative flex items-center rounded-lg text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground data-[status=active]:bg-surface-2 data-[status=active]:text-foreground ${
        fixedIcons ? "h-9 w-full justify-start gap-3 pl-2.5 pr-2" : collapsed ? "h-9 w-9 justify-center" : "gap-3 pl-5 pr-3 py-2"
      }`}
    >
      <span
        className={`absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r bg-primary opacity-0 transition-opacity group-data-[status=active]:opacity-100 ${
          collapsed && !fixedIcons ? "-left-2" : ""
        }`}
      />
      <Icon className="h-4 w-4 shrink-0" />
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.badge && (
            <Badge tone="brand" dot={false}>
              {item.badge}
            </Badge>
          )}
        </>
      )}
      {collapsed && item.badge && (
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary ring-2 ring-background" />
      )}
    </Link>
  );
}

function NavSection({
  title,
  items,
  collapsed,
  flush = false,
  fixedIcons = false,
}: {
  title: string;
  items: NavItem[];
  collapsed: boolean;
  flush?: boolean;
  fixedIcons?:boolean;
}) {
  return (
    <div
      className={`space-y-0.5 ${collapsed && !fixedIcons ? "flex flex-col items-center gap-0.5 space-y-0" : ""}`}
    >
      {(!collapsed || fixedIcons) && (
        <p
          className={`mb-0.5 ${fixedIcons ? "h-4 pl-2 leading-4" : flush ? "pl-2" : "pl-7"} pr-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground ${fixedIcons && collapsed ? "invisible" : ""}`}
        >
          {title}
        </p>
      )}
      {collapsed && !fixedIcons && <div className="my-2 h-px w-6 bg-border" />}
      {items.map((item) => (
        <NavLink key={menuItemId(item)} item={item} collapsed={collapsed} fixedIcons={fixedIcons} />
      ))}
    </div>
  );
}

/* ---------- Sidebar bottom actions ---------- */
function SidebarBottomActions({
  collapsed,
  onToggle,
  toggleOnly = false,
}: {
  collapsed: boolean;
  onToggle: () => void;
  toggleOnly?: boolean;
}) {
  return (
    <div
      className={`flex ${
        collapsed ? "flex-col items-center gap-1" : "flex-row items-center justify-around gap-1"
      }`}
    >
      {!toggleOnly && <NotificationsButton compact />}
      <button
        onClick={onToggle}
        className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
        aria-label="Alternar sidebar"
        title="Recolher/expandir sidebar (⌘\\)"
      >
        {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
      </button>
    </div>
  );
}

/* ---------- Sidebar user card ---------- */
function SidebarUser({ collapsed }: { collapsed: boolean }) {
  const user = useSession((s) => s.user);
  const logout = useSession((s) => s.logout);
  const loginPath = useSession((s) => s.loginPath);
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const btnRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const [pos, setPos] = React.useState<{ left: number; bottom: number }>({ left: 0, bottom: 0 });
  React.useEffect(() => {
    function onClick(e: MouseEvent) {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);
  React.useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos({ left: r.left, bottom: window.innerHeight - r.top + 8 });
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        title={collapsed ? user?.nome : undefined}
        className={`flex w-full items-center rounded-lg border border-border bg-surface-1 transition hover:bg-surface-2 ${
          collapsed ? "h-9 w-9 justify-center p-0" : "gap-2 px-2 py-1.5"
        }`}
      >
        <Avatar name={user?.nome ?? "?"} src={user?.avatarUrl} size={26} />
        {!collapsed && (
          <div className="min-w-0 flex-1 text-left">
            <div className="truncate text-xs font-medium">{user?.nome ?? "Convidado"}</div>
            <div className="truncate text-[10px] text-muted-foreground">{user?.email}</div>
          </div>
        )}
      </button>
      {open && (
        <div
          ref={menuRef}
          style={{ position: "fixed", left: pos.left, bottom: pos.bottom }}
          className="z-[100] w-[218px] origin-bottom-left animate-scale-in rounded-xl border border-border bg-popover p-1.5 shadow-elevated"
        >
          <div className="border-b border-border px-3 py-2.5">
            <div className="text-[15.4px] font-medium">{user?.nome}</div>
            <div className="truncate text-xs text-muted-foreground">{user?.email}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {user ? ROLE_META[user.role].label : ""}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">Último login: {displayDateTime(user?.lastAccessAt)}</div>
          </div>
          <button
            onClick={() => {
              setOpen(false);
              navigate({ to: "/perfil" });
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground transition hover:bg-surface-2"
          >
            <User className="h-4 w-4" /> Meu Perfil
          </button>
          <div className="my-1 h-px bg-border" />
          <ThemeModeMenuItem />
          <div className="my-1 h-px bg-border" />
          <button
            onClick={() => {
              setOpen(false);
              navigate({ to: "/ajuda" });
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground transition hover:bg-surface-2"
          >
            <CircleQuestionMark className="h-4 w-4" /> Central de Ajuda
          </button>
          <div className="my-1 h-px bg-border" />
          <button
            onClick={async () => {
              if (!window.confirm("Deseja realmente sair do sistema?")) return;
              await signOut();
              logout();
              navigate({ to: loginPath });
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-destructive transition hover:bg-destructive/10"
          >
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- Sidebar ---------- */
function Sidebar({ collapsed: preferenceCollapsed }: { collapsed: boolean }) {
  const hoverUserId = useSession(s => s.user?.id);
  const [hoverEnabled] = useSidebarHoverPreference(hoverUserId);
  const [pointerWithin, setPointerWithin] = React.useState(false);
  const collapsed = preferenceCollapsed && !(hoverEnabled && pointerWithin);
  const permissions = useSession((s) => s.user?.permissions);
  const roleKey = useSession((s) => s.user?.roleKey);
  const portalAccessProfile = useSession((s) => s.user?.portalAccessProfile);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const isCustomerPortal = roleKey === "customer_portal";
  const sysNav = isCustomerPortal
    ? []
    : settingsNav(permissions, modules).filter((item) => canSeeNavItem(item, permissions, modules));
  const visibleTopNav = isCustomerPortal
    ? []
    : topNav.filter((item) => canSeeNavItem(item, permissions, modules));
  const baseAdminGroups = filterAdminGroupsByPermissions(
    isCustomerPortal
      ? customerPortalGroups.map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              item.to !== CUSTOMER_PORTAL_DASHBOARD_PATH || portalAccessProfile === "FULL_ACCESS",
          ),
        }))
      : adminGroups,
    permissions,
    modules,
  );
  const visibleAdminGroups = useConfiguredAdminGroups(
    baseAdminGroups,
    permissions,
    modules,
    isCustomerPortal,
  );
  return (
    <aside
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setPointerWithin(true);
      }}
      onPointerLeave={() => setPointerWithin(false)}
      data-sidebar-preference-collapsed={preferenceCollapsed || undefined}
      data-sidebar-preview={preferenceCollapsed && hoverEnabled && pointerWithin || undefined}
      className={`hidden shrink-0 border-r border-border bg-surface-1 transition-[width] duration-200 ease-out md:flex md:flex-col ${
        collapsed ? "w-14" : "w-64"
      } sidebar-admin-compact`}
    >
      <div
        className={`flex h-14 shrink-0 items-center border-b border-border ${
          preferenceCollapsed ? "px-[9px]" : "px-4"
        }`}
      >
        <Link
          to={homeForSession(roleKey, permissions, modules, portalAccessProfile)}
          className="flex items-center gap-2"
        >
          <LogoMark size={36} />
          {!collapsed && <span className="text-sm font-semibold tracking-tight">Trixus</span>}
        </Link>
      </div>

      <nav
        className={`flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden py-3 ${
          preferenceCollapsed ? "sidebar-scroll-hover px-2" : "sidebar-scroll overflow-y-auto px-3"
        }`}
      >
        <div
          className={`space-y-0.5 ${collapsed && !preferenceCollapsed ? "flex flex-col items-center gap-0.5 space-y-0" : ""}`}
        >
          {visibleTopNav.map((item) => (
            <NavLink key={menuItemId(item)} item={item} collapsed={collapsed} fixedIcons={preferenceCollapsed} />
          ))}
        </div>
        {visibleAdminGroups.map((g) => (
          <NavSection key={g.title} title={g.title} items={g.items} collapsed={collapsed} flush fixedIcons={preferenceCollapsed} />
        ))}
      </nav>
      <div className={`shrink-0 border-t border-border ${preferenceCollapsed ? "px-2" : "px-3"} py-3`}>
        {sysNav.length > 0 && (
          <div
            className={`space-y-0.5 ${collapsed && !preferenceCollapsed ? "flex flex-col items-center gap-0.5 space-y-0" : ""}`}
          >
            {sysNav.map((item) => (
              <NavLink key={menuItemId(item)} item={item} collapsed={collapsed} fixedIcons={preferenceCollapsed} />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

/* ---------- User menu ---------- */
function UserMenu() {
  const user = useSession((s) => s.user);
  const logout = useSession((s) => s.logout);
  const loginPath = useSession((s) => s.loginPath);
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        data-profile-menu-trigger
        onClick={() => setOpen((v) => !v)}
        className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-surface-1 px-2 py-1 pr-3 transition hover:bg-surface-2"
      >
        <Avatar name={user?.nome ?? "?"} src={user?.avatarUrl} size={26} />
        <span className="hidden text-sm font-medium sm:inline">
          {user?.nome ?? "Convidado"}
        </span>
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-[218px] origin-top-right animate-scale-in rounded-xl border border-border bg-popover p-1.5 shadow-elevated">
          <div className="border-b border-border px-3 py-2.5">
            <div className="text-[15.4px] font-medium">{user?.nome}</div>
            <div className="truncate text-xs text-muted-foreground">{user?.email}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {user ? ROLE_META[user.role].label : ""}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">Último login: {displayDateTime(user?.lastAccessAt)}</div>
          </div>
          <button
            onClick={() => {
              setOpen(false);
              navigate({ to: "/perfil" });
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground transition hover:bg-surface-2"
          >
            <User className="h-4 w-4" /> Meu Perfil
          </button>
          <div className="my-1 h-px bg-border" />
          <ThemeModeMenuItem />
          <div className="my-1 h-px bg-border" />
          <button
            onClick={() => {
              setOpen(false);
              navigate({ to: "/ajuda" });
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground transition hover:bg-surface-2"
          >
            <CircleQuestionMark className="h-4 w-4" /> Central de Ajuda
          </button>
          <div className="my-1 h-px bg-border" />
          <button
            onClick={async () => {
              if (!window.confirm("Deseja realmente sair do sistema?")) return;
              await signOut();
              logout();
              navigate({ to: loginPath });
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-destructive transition hover:bg-destructive/10"
          >
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- Theme setting ---------- */
function ThemeModeMenuItem() {
  const { resolved, toggle } = useTheme();
  const isDark = resolved === "dark";
  return (
    <button
      onClick={toggle}
      role="switch"
      aria-checked={isDark}
      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground transition hover:bg-surface-2"
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      <span className="flex-1 text-left">{isDark ? "Modo Claro" : "Modo Escuro"}</span>
      <span
        aria-hidden="true"
        data-toggle-track
        className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${isDark ? "bg-primary" : "bg-muted"}`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${isDark ? "translate-x-4" : "translate-x-0"}`}
        />
      </span>
    </button>
  );
}

/* ---------- Topbar ---------- */
function Topbar({
  onToggleSidebar,
  onOpenMobileNav,
}: {
  onToggleSidebar: () => void;
  onOpenMobileNav: () => void;
}) {
  const crumbs = useBreadcrumbs();
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/80 px-3 backdrop-blur-xl md:gap-3 md:px-6">
      <button
        onClick={onToggleSidebar}
        className="hidden h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-foreground md:flex"
        aria-label="Alternar sidebar"
        title="Recolher/expandir sidebar (⌘\)"
      >
        <PanelLeftClose className="h-4 w-4" />
      </button>

      <nav
        aria-label="Breadcrumb"
        className="hidden min-w-0 flex-1 items-center gap-1.5 text-sm text-muted-foreground md:flex"
      >
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <React.Fragment key={c.href}>
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />}
              {last ? (
                <span className="truncate font-medium text-foreground">{c.label}</span>
              ) : (
                <Link to={c.href} className="truncate transition-colors hover:text-foreground">
                  {c.label}
                </Link>
              )}
            </React.Fragment>
          );
        })}
      </nav>

      <div className="flex min-w-0 flex-1 items-center gap-2 md:hidden">
        <button
          type="button"
          onClick={onOpenMobileNav}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
          aria-label="Abrir menu"
          title="Abrir menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <LogoMark size={33} />
        <span className="truncate text-sm font-semibold">Trixus</span>
      </div>

      <NotificationsButton />

      <UserMenu />
    </header>
  );
}

function NotificationsButton({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const user = useSession((s) => s.user);
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const enabled = !!user;
  const notifications = useQuery({
    queryKey: ["trixus", "notifications", "unread"],
    queryFn: () => notificationApi.list({ status: "UNREAD", pageSize: 10 }),
    enabled,
    refetchInterval: enabled ? 60_000 : false,
  });
  const unread = notifications.data?.unread ?? 0;

  React.useEffect(() => {
    if (!enabled) return;
    return onRealtimeEvent((event) => {
      if (
        event.event.startsWith("message.") ||
        event.event.startsWith("conversation.") ||
        event.event.startsWith("ticket.") ||
        event.event === "notification.created"
      ) {
        qc.invalidateQueries({ queryKey: ["trixus", "notifications"] });
      }
    });
  }, [enabled, qc]);

  React.useEffect(() => {
    function onClick(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  if (!enabled) return null;

  const markAllRead = async () => {
    await notificationApi.markAllRead();
    await qc.invalidateQueries({ queryKey: ["trixus", "notifications"] });
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
        aria-label="Notificações"
        title="Notificações"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          className={`absolute z-[120] mt-2 w-80 rounded-xl border border-border bg-popover p-2 shadow-elevated ${
            compact ? "bottom-11 left-0" : "right-0 top-9"
          }`}
        >
          <div className="flex items-center justify-between border-b border-border px-2 pb-2">
            <p className="text-sm font-semibold">Notificações</p>
            <button
              type="button"
              onClick={markAllRead}
              disabled={unread === 0}
              className="text-xs text-primary disabled:text-muted-foreground"
            >
              Marcar lidas
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto py-1">
            {notifications.isLoading ? (
              <p className="px-2 py-3 text-sm text-muted-foreground">Carregando...</p>
            ) : notifications.data?.items.length ? (
              notifications.data.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={async () => {
                    setOpen(false);
                    try {
                      const [target] = await Promise.all([
                        notificationApi.target(item.id),
                        notificationApi.markRead(item.id),
                      ]);
                      await qc.invalidateQueries({ queryKey: ["trixus", "notifications"] });
                      if (target.destination === "tasks") {
                        navigate({ to: "/chat/agendamentos", search: { taskId: target.taskId } });
                      } else if (target.destination === "history") {
                        navigate({
                          to: "/chat/historico-conversas",
                          search: { conversationId: target.conversationId },
                        });
                      } else {
                        navigate({
                          to: "/chat/$conversationId",
                          params: { conversationId: target.conversationId },
                        });
                      }
                    } catch (error) {
                      await qc.invalidateQueries({ queryKey: ["trixus", "notifications"] });
                      toast.error(
                        (error as Error).message ||
                          "Esta conversa não está disponível para o seu perfil.",
                      );
                    }
                  }}
                  className={`w-full rounded-lg px-2 py-2 text-left transition hover:bg-surface-2 ${item.entityType === "task" ? `border-l-4 ${item.priority === "high" ? "border-l-red-500" : item.priority === "medium" ? "border-l-amber-500" : "border-l-emerald-500"}` : ""}`}
                >
                  <p className="text-sm font-medium">{item.title}</p>
                  {item.body && (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.body}</p>
                  )}
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {displayDateTime(item.createdAt)}
                  </p>
                </button>
              ))
            ) : (
              <p className="px-2 py-3 text-sm text-muted-foreground">Nenhuma notificação nova.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Mobile side nav ---------- */
function MobileNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  const permissions = useSession((s) => s.user?.permissions);
  const roleKey = useSession((s) => s.user?.roleKey);
  const portalAccessProfile = useSession((s) => s.user?.portalAccessProfile);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const isCustomerPortal = roleKey === "customer_portal";
  const sysNav = isCustomerPortal
    ? []
    : settingsNav(permissions, modules).filter((item) => canSeeNavItem(item, permissions, modules));
  const visibleTopNav = isCustomerPortal
    ? []
    : topNav.filter((item) => canSeeNavItem(item, permissions, modules));
  const baseAdminGroups = filterAdminGroupsByPermissions(
    isCustomerPortal
      ? customerPortalGroups.map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              item.to !== CUSTOMER_PORTAL_DASHBOARD_PATH || portalAccessProfile === "FULL_ACCESS",
          ),
        }))
      : adminGroups,
    permissions,
    modules,
  );
  const visibleAdminGroups = useConfiguredAdminGroups(
    baseAdminGroups,
    permissions,
    modules,
    isCustomerPortal,
  );
  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Fechar menu"
          className="fixed inset-0 z-[190] bg-black/45 backdrop-blur-[1px] md:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-[200] flex w-72 max-w-[86vw] flex-col border-r border-border bg-surface-1 shadow-2xl transition-transform duration-200 md:hidden ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
          <Link
            to={homeForSession(roleKey, permissions, modules, portalAccessProfile)}
            className="flex items-center gap-2"
            onClick={onClose}
          >
            <LogoMark size={36} />
            <span className="text-sm font-semibold tracking-tight">Trixus</span>
          </Link>
          <CloseButton onClick={onClose} aria-label="Fechar menu" />
        </div>
        <nav className="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <div className="space-y-3">
            {visibleTopNav.length > 0 && (
              <div className="space-y-0.5">
                {visibleTopNav.map((item) => (
                  <MobileNavLink key={menuItemId(item)} item={item} onClose={onClose} />
                ))}
              </div>
            )}
            {visibleAdminGroups.map((group) => (
              <div key={group.title} className="space-y-0.5">
                <p className="mb-0.5 pl-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  {group.title}
                </p>
                <div className="space-y-0.5 pl-3">
                  {group.items.map((item) => (
                    <MobileNavLink key={menuItemId(item)} item={item} onClose={onClose} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>
        <div className="shrink-0 border-t border-border px-3 py-2">
          {sysNav.length > 0 && (
            <div className="space-y-0.5">
              {sysNav.map((item) => (
                <MobileNavLink key={menuItemId(item)} item={item} onClose={onClose} />
              ))}
            </div>
          )}

        </div>
      </aside>
    </>
  );
}

function MobileNavLink({ item, onClose }: { item: NavItem; onClose: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      state={navigationOriginState("sidebar")}
      search={item.search}
      activeOptions={{ exact: true }}
      onClick={onClose}
      className="group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-foreground data-[status=active]:bg-surface-2 data-[status=active]:text-foreground"
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.badge && (
        <Badge tone="brand" dot={false}>
          {item.badge}
        </Badge>
      )}
    </Link>
  );
}

/* ---------- Tenant auth gate ---------- */
function useTenantAuthGate() {
  const navigate = useNavigate();
  const user = useSession((s) => s.user);
  const loginPath = useSession((s) => s.loginPath);
  const hydrated = useSession((s) => s.hydrated);
  const entitlements = useTenantEntitlements(hydrated && !!user && user.role !== "super_admin");
  const modules = React.useMemo(
    () =>
      tenantModules(
        entitlements.data?.features,
        Boolean(entitlements.data) && !entitlements.isError,
      ),
    [entitlements.data, entitlements.isError],
  );
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const settingsLocation = useRouterState({select:s=>s.location});
  const settingsSearch = {tab:selectedSettingsTab(settingsLocation)};
  const sourcePath=sharedRegistrationSourcePath(pathname);
  const waitingForModule =
    ((pathname.startsWith("/dashboard-") && pathname !== "/dashboard-admin") ||
      pathname === "/cadastros" ||
      Object.values(SETTINGS_SECTIONS).some(section=>section.path===pathname) ||
      pathname.startsWith("/cadastros/assinaturas-") ||
      sourcePath==="/chat/instancias" ||
      ["/configuracoes/integracoes-telemetria","/configuracoes/eventos-telemetria"].includes(pathname) ||
      isChatOnlyTenantRoute(pathname) ||
      pathname === "/chat/instancias" ||
      pathname.startsWith("/chat/instancias/") ||
      pathname === "/" ||
      pathname === "/chat/campanhas" ||
      pathname.startsWith("/chat/campanhas/") ||
      pathname === "/assinaturas" ||
      pathname.startsWith("/assinaturas/") ||
      pathname.startsWith("/telemetria") ||
      pathname === "/chamados" ||
      pathname.startsWith("/chamados/") ||
      pathname === CUSTOMER_PORTAL_TICKETS_PATH ||
      pathname.startsWith(`${CUSTOMER_PORTAL_TICKETS_PATH}/`) ||
      pathname === CUSTOMER_PORTAL_DASHBOARD_PATH ||
      pathname.startsWith(`${CUSTOMER_PORTAL_DASHBOARD_PATH}/`)) &&
    entitlements.isPending;
  const authorized =
    hydrated &&
    !!user &&
    user.role !== "super_admin" &&
    !waitingForModule &&
    (isCentralRoute(pathname)
      ? pathname === "/dashboard-admin"
        ? canAccessCentralRoute(pathname, user.permissions, user.roleKey)
        : hasCentralAccess(user.permissions, user.roleKey)
      : canAccessSessionRoute(
          pathname,
          user.roleKey,
          user.permissions,
          modules,
          user.portalAccessProfile,
        ));
  React.useEffect(() => {
    if (!hydrated) return; // aguarda hidratação da sessão para não redirecionar em F5
    if (!user) {
      navigate({ to: loginPath });
      return;
    }
    if (user.role === "super_admin") {
      navigate({ to: "/admin" });
      return;
    }
    if (waitingForModule) return;
    if (
      isCentralRoute(pathname) &&
      (pathname === "/dashboard-admin"
        ? canAccessCentralRoute(pathname, user.permissions, user.roleKey)
        : hasCentralAccess(user.permissions, user.roleKey))
    )
      return;
    if (
      !canAccessSessionRoute(
        pathname,
        user.roleKey,
        user.permissions,
        modules,
        user.portalAccessProfile,
      )
    ) {
      navigate({
        to: homeForSession(
          user.roleKey,
          user.permissions,
          modules,
          user.portalAccessProfile,
        ) as never,
      });
    }
  }, [user, hydrated, loginPath, navigate, pathname, waitingForModule, modules]);
  return authorized;
}

/* ---------- Impersonation banner ---------- */
function ImpersonationBanner() {
  const imp = useSession((s) => s.impersonating);
  const stop = useSession((s) => s.stopImpersonation);
  const loginAs = useSession((s) => s.loginAs);
  const navigate = useNavigate();
  const expired = imp ? new Date(imp.expiresAt).getTime() <= Date.now() : false;
  const finish = React.useCallback(async () => {
    const handoff = readStoredHandoffImpersonation({ includeExpired: true });
    if (handoff) {
      try {
        await stopHandoffImpersonation();
      } finally {
        if (!getTrixusAccessToken()) {
          stop();
          const platformOrigin =
            currentAppSurface() === "unified" ? window.location.origin : platformAppOrigin();
          window.location.assign(`${platformOrigin}/admin`);
        }
      }
      return;
    }
    const restored = await stopStoredPlatformImpersonation();
    if (restored) loginAs(restored);
    stop();
    navigate({ to: "/admin" });
  }, [loginAs, navigate, stop]);
  React.useEffect(() => {
    if (!imp) return;
    const delay = Math.max(0, new Date(imp.expiresAt).getTime() - Date.now());
    const timer = window.setTimeout(finish, delay);
    return () => window.clearTimeout(timer);
  }, [finish, imp]);
  if (!imp) return null;
  return (
    <div className="flex items-center gap-3 border-b border-warning/40 bg-warning/10 px-4 py-2 text-xs text-warning-foreground md:px-6">
      <Zap aria-hidden="true" className="h-[30px] w-[30px] shrink-0 text-warning" />
      <span className="flex-1">
        Você está acessando o tenant <strong>{imp.empresaNome}</strong> como suporte. Ator real:{" "}
        <strong>{imp.actorEmail}</strong>. Expiração:{" "}
        <strong>{displayDateTime(imp.expiresAt)}</strong>.
      </span>
      <button
        disabled={expired}
        onClick={finish}
        className="rounded-md border border-warning/50 bg-background/40 px-2.5 py-1 text-xs font-medium hover:bg-background/60"
      >
        Encerrar acesso
      </button>
    </div>
  );
}

const RegistrationPageContext = React.createContext(false);
/** Match the effective authorized sidebar, including tenant customization and single-module menus. */
export function useCurrentScreenInSidebar() {
  const pathname = useRouterState({select:s=>s.location.pathname.replace(/\/$/, "")});
  const user = useSession(s=>s.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(entitlements.data?.features, Boolean(entitlements.data) && !entitlements.isError);
  const portal = user?.roleKey === "customer_portal";
  const groups = useConfiguredAdminGroups(
    portal ? [] : filterAdminGroupsByPermissions(adminGroups, user?.permissions, modules),
    user?.permissions, modules, portal,
  );
  return groups.some(group=>group.items.some(item=>item.to.replace(/\/$/, "") === pathname));
}

export function useRegistrationBackLink() {
  const location = useRouterState({select:s=>({pathname:s.location.pathname,state:s.location.state})});
  const inSidebar = useCurrentScreenInSidebar();
  return showHubReturn("registrations",location.pathname,pageNavigationOrigin(location.state),inSidebar);
}

/* ---------- Shell ---------- */
export function AppShell({ children }: { children: React.ReactNode }) {
  useAdaptiveAlertIcons();
  useInstanceAccessUpdates();
  const authorized = useTenantAuthGate();
  const { collapsed, toggle } = useSidebarState();
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const isNavigating = useRouterState({ select: (s) => s.isLoading || s.isTransitioning });
  const registrationPage = useRegistrationBackLink();
  if (!authorized) return null;
  return (
    <TenantOnboardingBoundary>
      <div className="flex h-screen h-dvh min-h-screen min-h-dvh overflow-hidden bg-background text-foreground">
        <TopProgress active={isNavigating} />
        <TaskAlerts /><ChatWaitingAlerts />
        <Sidebar collapsed={collapsed} />
        <div className={SHELL_COLUMN_CLASS}>
          <ImpersonationBanner />
          <OfflineBanner />
          <Topbar onToggleSidebar={toggle} onOpenMobileNav={() => setMobileNavOpen(true)} />
          <main className={SHELL_SCROLL_CONTENT_CLASS}>
            <RegistrationPageContext.Provider value={registrationPage}>{children}</RegistrationPageContext.Provider>
          </main>
          <MobileNav open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
        </div>
      </div>
    </TenantOnboardingBoundary>
  );
}

export function AppShellFull({ children, fitMobileViewport = false }: { children: React.ReactNode; fitMobileViewport?: boolean }) {
  const mobileViewportRef = useMobileVisualViewport(fitMobileViewport);
  useAdaptiveAlertIcons();
  useInstanceAccessUpdates();
  const authorized = useTenantAuthGate();
  const { collapsed, toggle } = useSidebarState();
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const isNavigating = useRouterState({ select: (s) => s.isLoading || s.isTransitioning });
  const registrationPage = useRegistrationBackLink();
  if (!authorized) return null;
  return (
    <TenantOnboardingBoundary>
      <div ref={mobileViewportRef} className="flex h-screen h-dvh min-h-screen min-h-dvh overflow-hidden bg-background text-foreground">
        <TopProgress active={isNavigating} />
        <TaskAlerts /><ChatWaitingAlerts />
        <Sidebar collapsed={collapsed} />
        <div className={SHELL_COLUMN_CLASS}>
          <ImpersonationBanner />
          <OfflineBanner />
          <Topbar onToggleSidebar={toggle} onOpenMobileNav={() => setMobileNavOpen(true)} />
          <main className={SHELL_FULL_CONTENT_CLASS}><RegistrationPageContext.Provider value={registrationPage}>{children}</RegistrationPageContext.Provider></main>
          <MobileNav open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
        </div>
      </div>
    </TenantOnboardingBoundary>
  );
}

export function PageContainer({
  children,
  className = "",
  compensateScrollbar = false,
}: {
  children: React.ReactNode;
  className?: string;
  compensateScrollbar?: boolean;
}) {
  const pageRef=React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(()=>{
    if(!compensateScrollbar)return;
    const page=pageRef.current;const main=page?.closest("main");if(!page||!main)return;
    const update=()=>{const gutter=Math.max(0,main.offsetWidth-main.clientWidth);const padding=parseFloat(getComputedStyle(page).paddingInlineStart)||0;page.style.paddingInlineEnd=`${Math.max(0,padding-gutter)}px`;};
    update();const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(update):null;observer?.observe(main);window.addEventListener("resize",update);
    return()=>{observer?.disconnect();window.removeEventListener("resize",update);page.style.removeProperty("padding-inline-end");};
  },[compensateScrollbar]);
  const registrationPage = React.useContext(RegistrationPageContext);
  return (
    <div
      ref={pageRef}
      className={`${PAGE_WIDTH_CLASS} ${PAGE_VERTICAL_CLASS} ${className}`}
    >
      {registrationPage && <Link to="/cadastros" className="mb-3 inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-primary"><ArrowLeft className="h-4 w-4"/>Todos os cadastros</Link>}
      {children}
    </div>
  );
}
