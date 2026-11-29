import { settingsGroups } from "./settings-catalog";
import { SETTINGS_SECTIONS } from "./settings-route-context";
import { dashboardAccess, firstAllowedDashboard } from "./dashboard-access";
import { groupedRoutePath } from "./grouped-route-paths";
import { sharedRegistrationSourcePath } from "./registration-route-paths";
import {
  canAccessCentralRoute,
  centralHome,
  hasCentralAccess,
  isCentralRoute,
} from "./central-module";
import { assertSessionResultOwner } from "./session-result-ownership";
import { canAccessRegistrations } from "./registration-catalog";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  acceptTenantInvitationWithTrixusApi,
  completeRequiredPasswordChangeWithTrixusApi,
  hydrateWithTrixusApi,
  getTrixusAccessToken,
  loginWithTrixusApi,
  loginCustomerPortalWithTrixusApi,
  logoutFromTrixusApi,
  readStoredHandoffImpersonation,
  readStoredPlatformImpersonation,
  selectTenantWithTrixusApi,
  selectCustomerPortalWithTrixusApi,
  TrixusApiError,
  type RequiredPasswordChange,
  type TenantSelectionRequired,
} from "@/lib/trixus-api";
import { effectiveSessionPermissions } from "@/lib/access-permissions";

/* ============================================================
   Trixus Session
   Store client-side de sessao, hidratado a partir da Trixus API.
   Mantem API compativel com os componentes existentes.
   ============================================================ */

export type Role = "super_admin" | "admin" | "supervisor" | "operator";
export type LoginPath = "/login" | "/login/portal-cliente";

export type SessionUser = {
  lastAccessAt?: string | null;
  id: string;
  roleId?: string;
  nome: string;
  email: string;
  role: Role;
  roleKey?: string;
  empresaId?: string;
  empresaNome?: string;
  avatarUrl?: string;
  keepSidebarCollapsed?: boolean;
  chatBubbleColor?: string;
  chatBubbleTextColor?: string;
  customerBubbleColor?: string;
  customerBubbleTextColor?: string;
  chatBackgroundColor?: string;
  chatBackgroundMode?: "IMAGE" | "COLOR";
  permissions?: string[];
  portalAccessId?: string;
  portalAccessProfile?: "COLLABORATOR" | "MANAGER" | "FULL_ACCESS";
};

export const CUSTOMER_PORTAL_TICKETS_PATH = "/portal-cliente/chamados" as const;
export const CUSTOMER_PORTAL_DASHBOARD_PATH = "/portal-cliente/dashboard" as const;

export const ROLE_META: Record<Role, { label: string; scope: string }> = {
  super_admin: { label: "Super Admin", scope: "Plataforma Trixus" },
  admin: { label: "Administrador", scope: "Empresa" },
  supervisor: { label: "Supervisor", scope: "Empresa" },
  operator: { label: "Atendente", scope: "Central de Atendimento" },
};

export function loginPathForRoleKey(roleKey?: string): LoginPath {
  return roleKey === "customer_portal" ? "/login/portal-cliente" : "/login";
}

export const TENANT_ROUTE_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  "/": ["dashboard.read"],
  "/chat": ["conversations.read"],
  "/clientes": ["contacts.read"],
  "/contatos": ["contacts.read"],
  "/chat/historico-conversas": ["history.read"],
  "/atendentes": ["users.read"],
  "/perfis": ["roles.read"],
  "/departamentos": ["departments.read"],
  "/chat/etiquetas": ["chat.tags.read"],
  "/chat/mensagens-rapidas": ["chat.quick_replies.read"],
  "/chat/agendamentos": ["schedules.read"],
  "/chat/campanhas": ["campaigns.read"],
  "/chat/filas": ["conversations.read"],
  "/bi": ["contacts.read", "conversations.read", "campaigns.read", "tickets.read"],
  "/chat/instancias": ["connections.read"],
  "/chat/grupos": ["groups.read"],
  "/chat/fluxo-bot": ["bot_flows.read"],
  "/chat/automacoes": ["automations.read"],
  "/agente-ia": ["ai_agents.read"],
  "/dashboard-chat": ["dashboard.read"],
  "/chamados": ["tickets.read"],
  "/telemetria": ["telemetry.read"],
  "/dashboard-telemetria": ["telemetry.dashboard.read"],
  "/telemetria/relatorios": ["telemetry.dashboard.read"],
  "/assinaturas": [
    "subscriptions.products.read",
    "subscriptions.plans.read",
    "subscriptions.contracts.read",
    "subscriptions.finance.read",
  ],
  [CUSTOMER_PORTAL_TICKETS_PATH]: ["tickets.read"],
  [CUSTOMER_PORTAL_DASHBOARD_PATH]: ["tickets.read"],
  "/configuracoes": [
    "settings.manage",
    "chat.configure",
    "tickets.configure",
    "telemetry.settings.configure",
  ],
  "/relatorios": ["contacts.read", "conversations.read", "campaigns.read", "tickets.read"],
};

const TENANT_PUBLIC_ROUTES = new Set(["/perfil", "/ajuda"]);

// Ordem da navegação universal do tenant: dashboard, operação e administração.
const TENANT_HOME_CANDIDATES = [
  "/",
  "/chat",
  "/contatos",
  "/chat/grupos",
  "/chat/historico-conversas",
  "/atendentes",
  "/perfis",
  "/departamentos",
  "/chat/etiquetas",
  "/chat/mensagens-rapidas",
  "/chat/agendamentos",
  "/chat/campanhas",
  "/chat/instancias",
  "/chat/fluxo-bot",
  "/chat/automacoes",
  "/agente-ia",
  "/clientes",
  "/chamados",
  "/telemetria",
  "/assinaturas",
  "/admin",
  "/configuracoes",
] as const;

function matchingTenantRoute(pathname: string) {
  pathname = groupedRoutePath(pathname);
  return Object.keys(TENANT_ROUTE_PERMISSIONS)
    .filter((candidate) =>
      candidate === "/"
        ? pathname === "/"
        : pathname === candidate || pathname.startsWith(candidate + "/"),
    )
    .sort((left, right) => right.length - left.length)[0];
}

const CHAT_ONLY_ROUTES = new Set([
  "/dashboard-chat",
  "/chat",
  "/chat/filas",
  "/chat/historico-conversas",
  "/chat/grupos",
  "/chat/etiquetas",
  "/chat/mensagens-rapidas",
  "/chat/agendamentos",
  "/chat/fluxo-bot",
  "/chat/automacoes",
]);

export function isChatOnlyTenantRoute(pathname: string): boolean {
  if (pathname === "/cadastros/agentes-ia" || pathname === "/cadastros/agente-ia") return false;
  pathname = sharedRegistrationSourcePath(pathname);
  const route = matchingTenantRoute(pathname);
  return Boolean(route && CHAT_ONLY_ROUTES.has(route));
}

export function canAccessTenantRoute(
  pathname: string,
  permissions?: readonly string[],
  modules?: Partial<
    Record<"chat" | "campaigns" | "tickets" | "subscriptions" | "telemetry", boolean>
  >,
): boolean {
  if (
    ["/cadastros/agentes-ia", "/cadastros/agente-ia", "/chamados/agente-ia", "/agente-ia"].includes(
      pathname,
    )
  )
    return (
      (modules?.chat === true ||
        modules?.tickets === true ||
        modules?.telemetry === true ||
        modules?.subscriptions === true) &&
      permissions?.includes("ai_agents.read") === true
    );
  if (
    ["/cadastros/automacoes", "/chat/automacoes", "/automacoes"].includes(pathname) &&
    !hasCentralAccess(permissions)
  )
    return false;
  const settingsSection = Object.entries(SETTINGS_SECTIONS).find(
    ([, section]) => section.path === pathname,
  )?.[0];
  if (settingsSection)
    return settingsGroups({ permissions }, modules).some(
      (group) => group.id === settingsSection && group.entries.length > 0,
    );
  if (
    ["/configuracoes/integracoes-telemetria", "/configuracoes/eventos-telemetria"].includes(
      pathname,
    )
  )
    return modules?.telemetry === true && permissions?.includes("telemetry.read") === true;
  const operationalContextPermissions: Record<string, string> = {
    "/cadastros/assinaturas-produtos": "subscriptions.products.read",
    "/cadastros/assinaturas-planos": "subscriptions.plans.read",
    "/cadastros/assinaturas-contratos": "subscriptions.contracts.read",
    "/cadastros/assinaturas-faturas": "subscriptions.finance.read",
  };
  if (pathname === "/cadastros/assinaturas-produtos" && hasCentralAccess(permissions))
    return canAccessCentralRoute("/assinaturas/produtos", permissions);
  if (operationalContextPermissions[pathname])
    return (
      modules?.subscriptions === true &&
      permissions?.includes(operationalContextPermissions[pathname]) === true
    );
  pathname = groupedRoutePath(pathname);
  if (
    ["/configuracoes", "/configuracoes/empresas-menu"].includes(pathname) &&
    permissions?.includes("settings.manage")
  )
    return true;
  if (pathname === "/dashboard-telemetria")
    return (
      modules?.telemetry === true && permissions?.includes("telemetry.dashboard.read") === true
    );
  if (pathname === "/chamados/clientes" || pathname === "/assinaturas/clientes")
    return (
      modules?.[pathname === "/chamados/clientes" ? "tickets" : "subscriptions"] === true &&
      permissions?.includes("contacts.read") === true
    );
  if (pathname === "/telemetria/clientes")
    return (
      modules?.telemetry === true &&
      permissions?.includes("telemetry.read") === true &&
      permissions?.includes("contacts.read") === true
    );
  if (pathname === "/telemetria" || pathname.startsWith("/telemetria/"))
    return (
      modules?.telemetry === true &&
      permissions?.includes(
        pathname === "/telemetria/relatorios" ? "telemetry.dashboard.read" : "telemetry.read",
      ) === true
    );
  if (pathname === "/dashboard-chat")
    return modules?.chat === true && permissions?.includes("dashboard.read") === true;
  if (pathname === "/dashboard-chamados")
    return modules?.tickets === true && permissions?.includes("tickets.dashboard.read") === true;
  if (pathname === "/dashboard-assinaturas")
    return (
      modules?.subscriptions === true &&
      permissions?.includes("subscriptions.dashboard.read") === true
    );
  if (
    (pathname === "/cadastros/empresa" ||
      pathname === "/configuracoes" ||
      pathname === "/configuracoes/plataforma") &&
    canAccessCentralRoute("/assinaturas/configuracoes", permissions)
  )
    return true;
  const operationalSubscriptions = pathname === "/cadastros/assinaturas";
  pathname = sharedRegistrationSourcePath(pathname);
  if (
    !operationalSubscriptions &&
    pathname === "/assinaturas" &&
    canAccessCentralRoute(pathname, permissions)
  )
    return true;
  if (isCentralRoute(pathname)) return canAccessCentralRoute(pathname, permissions);
  if (pathname === "/") return true; // Authenticated dashboard landing; each panel has its own gate.
  if (pathname === "/cadastros") {
    const resolvedModules = modules ?? { chat: true, tickets: true, subscriptions: true };
    return (
      permissions?.includes("settings.manage") === true ||
      canAccessRegistrations(permissions, resolvedModules) ||
      [
        "/chat",
        "/chat/historico-conversas",
        "/chat/campanhas",
        "/chat/agendamentos",
        "/chamados",
        "/assinaturas/produtos",
        "/assinaturas/planos",
        "/assinaturas",
        "/assinaturas/financeiro",
        "/assinaturas/tenants",
        "/assinaturas/controle-tenants",
      ].some((path) => canAccessTenantRoute(path, permissions, resolvedModules))
    );
  }
  if (TENANT_PUBLIC_ROUTES.has(pathname)) return true;
  const route = matchingTenantRoute(pathname);
  if (!route) return false;
  if (isChatOnlyTenantRoute(pathname) && modules?.chat === false) return false;
  if (route === "/chat/instancias" && modules?.chat === false) return false;
  if (route === "/assinaturas" && modules?.subscriptions === false) return false;
  if (route === "/chat/campanhas" && modules?.chat === false) return false;
  if (
    (route === "/chamados" ||
      route === CUSTOMER_PORTAL_TICKETS_PATH ||
      route === CUSTOMER_PORTAL_DASHBOARD_PATH) &&
    modules?.tickets === false
  )
    return false;
  const required = TENANT_ROUTE_PERMISSIONS[route];
  return required.some((permission) => permissions?.includes(permission));
}

export function tenantHomeForPermissions(
  permissions?: readonly string[],
  modules?: Partial<
    Record<"chat" | "campaigns" | "tickets" | "subscriptions" | "telemetry", boolean>
  >,
): string {
  return (
    TENANT_HOME_CANDIDATES.find(
      (route) =>
        (route !== "/" ||
          firstAllowedDashboard(
            dashboardAccess(
              { permissions },
              modules ?? { chat: true, tickets: true, subscriptions: true, telemetry: true },
            ),
          ) !== null) &&
        canAccessTenantRoute(route, permissions, modules),
    ) ?? "/perfil"
  );
}

export function homeForSession(
  roleKey?: string,
  permissions?: readonly string[],
  modules?: Partial<
    Record<"chat" | "campaigns" | "tickets" | "subscriptions" | "telemetry", boolean>
  >,
  portalAccessProfile?: SessionUser["portalAccessProfile"],
): string {
  return roleKey === "customer_portal"
    ? portalAccessProfile === "FULL_ACCESS"
      ? CUSTOMER_PORTAL_DASHBOARD_PATH
      : CUSTOMER_PORTAL_TICKETS_PATH
    : tenantHomeForPermissions(permissions, modules);
}

export function canAccessSessionRoute(
  pathname: string,
  roleKey?: string,
  permissions?: readonly string[],
  modules?: Partial<
    Record<"chat" | "campaigns" | "tickets" | "subscriptions" | "telemetry", boolean>
  >,
  portalAccessProfile?: SessionUser["portalAccessProfile"],
): boolean {
  const isPortalTicketsRoute =
    pathname === CUSTOMER_PORTAL_TICKETS_PATH ||
    pathname.startsWith(`${CUSTOMER_PORTAL_TICKETS_PATH}/`);
  const isPortalDashboardRoute =
    pathname === CUSTOMER_PORTAL_DASHBOARD_PATH ||
    pathname.startsWith(`${CUSTOMER_PORTAL_DASHBOARD_PATH}/`);
  if (roleKey === "customer_portal") {
    if (isPortalDashboardRoute && portalAccessProfile !== "FULL_ACCESS") return false;
    return (
      (isPortalTicketsRoute || isPortalDashboardRoute) &&
      canAccessTenantRoute(pathname, permissions, modules)
    );
  }
  if (isPortalTicketsRoute || isPortalDashboardRoute) return false;
  return canAccessTenantRoute(pathname, permissions, modules);
}

type SessionState = {
  user: SessionUser | null;
  loginPath: LoginPath;
  impersonating: {
    sessionId: string;
    empresaId: string;
    empresaNome: string;
    membershipId: string;
    expiresAt: string;
    actorName: string;
    actorEmail: string;
  } | null;
  hydrated: boolean;
  error: string | null;
  loginAs: (user: SessionUser) => void;
  logout: () => void;
  impersonate: (input: {
    sessionId: string;
    empresaId: string;
    empresaNome: string;
    membershipId: string;
    expiresAt: string;
    actorName: string;
    actorEmail: string;
  }) => void;
  stopImpersonation: () => void;
};

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      user: null,
      loginPath: "/login",
      impersonating: null,
      hydrated: false,
      error: null,
      loginAs: (user) => {
        assertSessionResultOwner(user);
        set({
          user,
          loginPath: loginPathForRoleKey(user.roleKey),
          impersonating: null,
          hydrated: true,
          error: null,
        });
      },
      logout: () => set({ user: null, impersonating: null, error: null }),
      impersonate: (input) => set({ impersonating: input }),
      stopImpersonation: () => set({ impersonating: null }),
    }),
    {
      name: "trixus.session",
      version: 1,
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<SessionState>;
        const user = persisted.user
          ? {
              ...persisted.user,
              permissions: effectiveSessionPermissions(
                persisted.user.role,
                persisted.user.permissions,
              ),
            }
          : null;
        const loginPath =
          persisted.loginPath === "/login/portal-cliente" || persisted.loginPath === "/login"
            ? persisted.loginPath
            : loginPathForRoleKey(user?.roleKey);
        return {
          ...currentState,
          ...persisted,
          user: null,
          loginPath,
          hydrated: false,
          impersonating: null,
        };
      },
    },
  ),
);

export function currentRoleHome(
  role: Role | undefined,
  permissions = useSession.getState().user?.permissions,
): string {
  if (!role) return "/login";
  return hasCentralAccess(permissions)
    ? centralHome(permissions)
    : role === "super_admin"
      ? "/admin"
      : tenantHomeForPermissions(permissions);
}

export async function hydrateSession(
  options: { preserveUserOnTransientError?: boolean } = {},
): Promise<void> {
  const impersonation = readStoredPlatformImpersonation();
  const handoffImpersonation = readStoredHandoffImpersonation();
  try {
    const user = await hydrateWithTrixusApi();
    assertSessionResultOwner(user);
    useSession.setState({
      user,
      loginPath: loginPathForRoleKey(user.roleKey),
      impersonating: handoffImpersonation
        ? {
            sessionId: handoffImpersonation.id,
            empresaId: handoffImpersonation.tenant.id,
            empresaNome: handoffImpersonation.tenant.name,
            membershipId: handoffImpersonation.membershipId,
            expiresAt: handoffImpersonation.expiresAt,
            actorName: handoffImpersonation.actorUser.name,
            actorEmail: handoffImpersonation.actorUser.email,
          }
        : impersonation
          ? {
              sessionId: impersonation.id,
              empresaId: impersonation.tenant.id,
              empresaNome: impersonation.tenant.name,
              membershipId: impersonation.membershipId,
              expiresAt: impersonation.expiresAt,
              actorName: impersonation.actorUser.nome,
              actorEmail: impersonation.actorUser.email,
            }
          : null,
      hydrated: true,
      error: null,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      if (!getTrixusAccessToken()) useSession.setState({ user: null, hydrated: true, error: null });
      return;
    }
    const definiteAuthenticationFailure =
      error instanceof TrixusApiError && (error.status === 401 || error.status === 403);
    if (
      options.preserveUserOnTransientError &&
      useSession.getState().user &&
      !definiteAuthenticationFailure
    ) {
      useSession.setState({ hydrated: true, error: null });
      return;
    }
    useSession.setState({ user: null, hydrated: true, error: (error as Error).message });
  }
}

export async function signIn(
  email: string,
  password: string,
): Promise<RequiredPasswordChange | TenantSelectionRequired | null> {
  const result = await loginWithTrixusApi(email, password);
  if ("passwordChangeRequired" in result || "tenantSelectionRequired" in result) return result;
  useSession.getState().loginAs(result);
  return null;
}

export async function signInCustomerPortal(
  login: string,
  password: string,
): Promise<TenantSelectionRequired | null> {
  const result = await loginCustomerPortalWithTrixusApi(login, password);
  if ("tenantSelectionRequired" in result) return result;
  useSession.getState().loginAs(result);
  return null;
}

export async function completeRequiredPasswordChange(input: {
  setupToken: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<TenantSelectionRequired | null> {
  const result = await completeRequiredPasswordChangeWithTrixusApi(input);
  if ("tenantSelectionRequired" in result) return result;
  useSession.getState().loginAs(result);
  return null;
}

export async function selectTenant(input: {
  selectionToken: string;
  selectionId?: string;
  tenantId?: string;
}): Promise<RequiredPasswordChange | null> {
  const result = await selectTenantWithTrixusApi(input);
  if ("passwordChangeRequired" in result) return result;
  useSession.getState().loginAs(result);
  return null;
}

export async function selectCustomerPortal(input: {
  selectionToken: string;
  selectionId: string;
}): Promise<void> {
  const result = await selectCustomerPortalWithTrixusApi(input);
  useSession.getState().loginAs(result);
}

export async function acceptTenantInvitation(input: {
  token: string;
  password: string;
  name?: string;
}): Promise<void> {
  const user = await acceptTenantInvitationWithTrixusApi(input);
  useSession.getState().loginAs(user);
}

export async function signOut(): Promise<void> {
  const scope = () => {
    const state = useSession.getState();
    return JSON.stringify([
      state.user?.id,
      state.user?.empresaId,
      state.user?.portalAccessId,
      state.impersonating?.sessionId,
    ]);
  };
  const startedScope = scope();
  await logoutFromTrixusApi();
  if (getTrixusAccessToken() || scope() !== startedScope) return;
  useSession.setState({ user: null, impersonating: null, hydrated: true });
  localStorage.setItem("trixus.session.logoutAt", String(Date.now()));
}
