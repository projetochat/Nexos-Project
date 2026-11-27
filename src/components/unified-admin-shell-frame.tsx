import * as React from "react";
import {
  Bot,
  Building2,
  CalendarClock,
  CreditCard,
  Headset,
  History,
  LayoutDashboard,
  Layers3,
  Megaphone,
  Menu,
  MessagesSquare,
  Network,
  Package,
  PanelLeftClose,
  Receipt,
  Settings,
  ShieldCheck,
  Sparkles,
  Tag,
  Ticket,
  Users,
  UsersRound,
  Wifi,
  Workflow,
  Zap,
} from "lucide-react";
import { Avatar, LogoMark } from "./ui-kit";
import { Modal } from "./modal";
import {
  canPresentUnifiedAdmin,
  unifiedAdminNavigation,
  type UnifiedCentralSession,
  type UnifiedNavigationItem,
  type UnifiedOperationalContext,
} from "@/lib/unified-admin-navigation";

type Props = {
  enabled: boolean;
  centralSession: UnifiedCentralSession | null;
  operationalContext: UnifiedOperationalContext | null;
  pathname: string;
  onNavigate: (to: string) => void;
  /** Existing account/theme/logout actions supplied by the central session owner. */
  headerActions: React.ReactNode;
  children: React.ReactNode;
};

const navigationIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  Bot,
  Building2,
  CalendarClock,
  CreditCard,
  Headset,
  History,
  LayoutDashboard,
  Layers3,
  Megaphone,
  MessagesSquare,
  Network,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  Sparkles,
  Tag,
  Ticket,
  Users,
  UsersRound,
  Wifi,
  Workflow,
  Zap,
};

/** Visual frame only: never authenticates, requests credentials, or replaces either authority. */
export function UnifiedAdminShellFrame(props: Props) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const allowed = canPresentUnifiedAdmin(
    props.enabled,
    props.centralSession,
    props.operationalContext,
  );
  React.useEffect(() => setMobileOpen(false), [props.pathname, allowed]);
  if (!allowed || !props.centralSession || !props.operationalContext) return null;
  const groups = unifiedAdminNavigation(props.operationalContext);
  const system: UnifiedNavigationItem = {
    to: "/assinaturas/configuracoes",
    label: "Configurações da Plataforma",
    icon: "Settings",
  };
  function navigate(to: string) {
    setMobileOpen(false);
    props.onNavigate(to);
  }
  function navItem(item: UnifiedNavigationItem, compact: boolean) {
    const Icon = navigationIcons[item.icon] ?? Settings;
    const active =
      item.to === "/admin"
        ? props.pathname === "/admin"
        : props.pathname === item.to || props.pathname.startsWith(item.to + "/");
    return (
      <a
        key={item.to}
        href={item.to}
        aria-current={active ? "page" : undefined}
        title={compact ? item.label : undefined}
        onClick={(event) => {
          event.preventDefault();
          navigate(item.to);
        }}
        className={`group relative flex items-center rounded-lg text-sm font-medium transition-colors hover:bg-surface-2 hover:text-foreground ${active ? "bg-surface-2 text-foreground" : "text-muted-foreground"} ${compact ? "h-9 w-9 justify-center" : "gap-3 px-3 py-2"}`}
      >
        <Icon className="h-4 w-4 shrink-0" />
        {!compact && <span className="truncate">{item.label}</span>}
      </a>
    );
  }
  function navigation(compact: boolean) {
    return groups.map((group, index) => (
      <div
        key={group.title || "dashboard"}
        className={compact ? "flex flex-col items-center gap-0.5" : "space-y-0.5"}
      >
        {group.title && !compact && (
          <p className="mb-1 mt-3 px-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            {group.title}
          </p>
        )}
        {compact && index > 0 && <div className="my-2 h-px w-6 bg-border" />}
        {group.items.map((item) => navItem(item, compact))}
      </div>
    ));
  }
  return (
    <div
      className="flex h-dvh overflow-hidden bg-background text-foreground"
      data-unified-admin-frame
    >
      <aside
        className={`hidden h-dvh shrink-0 self-start border-r border-border bg-surface-1 transition-[width] duration-200 ease-out lg:sticky lg:top-0 lg:flex lg:flex-col ${collapsed ? "w-14" : "w-64"}`}
      >
        <div
          className={`flex h-14 shrink-0 items-center border-b border-border ${collapsed ? "justify-center" : "px-4"}`}
        >
          <LogoMark size={36} />
          {!collapsed && <span className="ml-2 text-sm font-semibold tracking-tight">Trixus</span>}
        </div>
        <nav
          aria-label="Navegação unificada"
          className={`min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden py-3 ${collapsed ? "px-2" : "px-3"}`}
        >
          {navigation(collapsed)}
        </nav>
        <div className={`shrink-0 border-t border-border py-3 ${collapsed ? "px-2" : "px-3"}`}>
          {navItem(system, collapsed)}
        </div>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/80 px-3 backdrop-blur-xl md:gap-3 md:px-6">
          <button
            type="button"
            aria-label="Alternar sidebar"
            className="hidden h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 lg:flex"
            onClick={() => setCollapsed((value) => !value)}
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Abrir menu"
            className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              Trixus{" "}
              <span className="text-muted-foreground">· {props.operationalContext.tenantName}</span>
            </p>
            {props.pathname.startsWith("/admin") && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-widest text-accent">
                <ShieldCheck className="h-3 w-3" /> Administração da Plataforma
              </span>
            )}
          </div>
          {props.headerActions || <Avatar name={props.centralSession.nome} size={26} />}
        </header>
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
          {props.children}
        </main>
      </div>
      <Modal open={mobileOpen} onClose={() => setMobileOpen(false)} title="Trixus" size="sm">
        <nav aria-label="Navegação unificada mobile" className="space-y-1">
          {navigation(false)}
          <div className="mt-3 border-t border-border pt-3">{navItem(system, false)}</div>
        </nav>
      </Modal>
    </div>
  );
}

export function UnifiedDashboardTabs({
  enabled,
  centralSession,
  operationalContext,
  value,
  onChange,
}: Pick<Props, "enabled" | "centralSession" | "operationalContext"> & {
  value: "general" | "platform";
  onChange: (value: "general" | "platform") => void;
}) {
  if (!canPresentUnifiedAdmin(enabled, centralSession, operationalContext)) return null;
  return (
    <div
      role="tablist"
      aria-label="Contexto do Dashboard"
      className="mb-3 flex gap-2 overflow-x-auto border-b border-border pb-3"
    >
      {(
        [
          ["general", "Visão Geral"],
          ["platform", "Administração da Plataforma"],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`shrink-0 rounded-xl border px-4 py-2 text-sm font-medium transition ${value === key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface-1 hover:bg-surface-2"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
