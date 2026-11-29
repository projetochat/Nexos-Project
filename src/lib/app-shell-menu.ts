import type * as React from "react";
import {
  Bell,
  LayoutDashboard,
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
import { UserGroupIcon } from "@/components/user-group-icon";
import type { RegistrationEntry } from "@/lib/registration-catalog";
import { registrationGroups, isChatOnlyTenant } from "@/lib/registration-catalog";
import { registrationIcons } from "@/components/registration-icons";
import { hasCentralAccess, isCentralRoute, canAccessCentralRoute } from "@/lib/central-module";
import {
  canAccessTenantRoute,
  CUSTOMER_PORTAL_DASHBOARD_PATH,
  CUSTOMER_PORTAL_TICKETS_PATH,
} from "@/lib/session";
import { menuItemId } from "@/lib/menu-item-id";
import { applyMenuLayout } from "@/lib/menu-layout";
import { singleModuleRegistrationMenu } from "@/lib/single-module-registration-menu";
import { useMenuLayout } from "@/hooks/use-menu-layout";
export /* ============================================================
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

export // Itens exibidos no topo da sidebar (sem agrupador).
const topNav: NavItem[] = [{ to: "/", label: "Dashboards", icon: LayoutDashboard }];

export // Navegação universal do tenant, filtrada exclusivamente pelas permissões do perfil.
const adminGroups: { title: string; items: NavItem[] }[] = [
  {
    title: "Geral",
    items: [{ to: "/cadastros/agentes-ia", label: "Agentes de IA", icon: Sparkles }],
  },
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
  {
    title: "Chamados",
    items: [
      { to: "/chamados", label: "Chamados", icon: Ticket },
      { to: "/chamados/clientes", label: "Clientes", icon: Building2 },
    ],
  },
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

export const customerPortalGroups: { title: string; items: NavItem[] }[] = [
  {
    title: "Portal do Cliente",
    items: [
      { to: CUSTOMER_PORTAL_DASHBOARD_PATH, label: "Dashboard", icon: LayoutDashboard },
      { to: CUSTOMER_PORTAL_TICKETS_PATH, label: "Chamados", icon: Ticket },
    ],
  },
];

export function canSeeNavItem(
  item: NavItem,
  permissions?: string[],
  modules?: Parameters<typeof canAccessTenantRoute>[2],
) {
  return item.to === "/admin"
    ? hasCentralAccess(permissions)
    : canAccessTenantRoute(item.to, permissions, modules);
}

export function filterAdminGroupsByPermissions(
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
        if (group.title === "Chat" && item.to === "/cadastros/contatos" && !modules?.chat)
          return false;
        return isCentralRoute(item.to)
          ? canAccessCentralRoute(item.to, permissions)
          : canAccessTenantRoute(item.to, permissions, modules);
      }),
    }))
    .filter((group) => group.items.length > 0);
}

export function registrationMenuItems(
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
          icon:
            entry.to === "/cadastros/contatos"
              ? UserPlus
              : (registrationIcons[entry.icon] ?? Database),
        });
    }
  return items;
}

export function useConfiguredAdminGroups(
  groups: { title: string; items: NavItem[] }[],
  permissions: readonly string[] | undefined,
  modules: Parameters<typeof registrationGroups>[1],
  isCustomerPortal: boolean,
) {
  const { layout } = useMenuLayout();
  return effectiveAdminMenu(groups, permissions, modules, isCustomerPortal, layout);
}

export function effectiveAdminMenu(
  groups: { title: string; items: NavItem[] }[],
  permissions: readonly string[] | undefined,
  modules: Parameters<typeof registrationGroups>[1],
  isCustomerPortal: boolean,
  layout: Parameters<typeof applyMenuLayout>[2],
) {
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
      icon:
        entry.to === "/cadastros/contatos" ? UserPlus : (registrationIcons[entry.icon] ?? Database),
    })),
  );
  return (
    hasCentralAccess(permissions)
      ? configured
      : singleModuleRegistrationMenu(configured, modules ?? {}, registrations)
  )
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          item.to !== "/cadastros" &&
          !(item.to === "/cadastros/clientes" && isChatOnlyTenant(modules ?? {}, permissions)),
      ),
    }))
    .map((group) => ({
      ...group,
      items: group.items.map((item) =>
        item.to === "/cadastros/atendentes" && isChatOnlyTenant(modules ?? {}, permissions)
          ? { ...item, label: "Atendentes" }
          : item,
      ),
    }))
    .filter((group) => group.items.length > 0)
    .sort((a, b) => {
      const rank = (title: string) =>
        title.toLocaleLowerCase("pt-BR") === "conexões"
          ? 3
          : title.toLocaleLowerCase("pt-BR") === "cadastros"
            ? 2
            : title.toLocaleLowerCase("pt-BR") === "assinaturas"
              ? 1
              : 0;
      return rank(a.title) - rank(b.title);
    });
}
