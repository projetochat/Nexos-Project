import { SHELL_COLUMN_CLASS, SHELL_SCROLL_CONTENT_CLASS } from "./trixus-library/shell-layout";
import {navigationOriginState,pageNavigationOrigin} from "@/lib/page-navigation-origin";
import {PAGE_WIDTH_CLASS,PAGE_VERTICAL_CLASS} from "@/lib/page-layout";
import * as React from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Building2,
  CreditCard,
  Receipt,
  Settings,
  ChevronRight,
  PanelLeftClose,
  Bell,
  LogOut,
  ShieldCheck,
  Package,
  Layers3,
  Moon,
  Sun,
  Menu,
  X,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { LogoMark, Avatar, Button, CloseButton, Field, Input } from "./ui-kit";
import { Modal } from "./modal";
import { OfflineBanner, TopProgress } from "./feedback";
import { useTheme } from "./theme-context";
import { isCurrentAdminNavRoute } from "../lib/admin-route";
import { clearTrixusApiSession, platformApi } from "@/lib/trixus-api";
import { useSession, ROLE_META } from "@/lib/session";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";

/* ============================================================
   Trixus · Admin Shell (Painel Super Admin — Plataforma SaaS)
   Ambiente exclusivo do proprietário. Não possui atendimento.
   ============================================================ */

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

const negocioNav: NavItem[] = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { to: "/cadastros/clientes", label: "Clientes", icon: Building2 },
  { to: "/cadastros/assinaturas-produtos", label: "Produtos", icon: Package },
  { to: "/assinaturas/planos", label: "Planos", icon: Package },
  { to: "/assinaturas", label: "Assinaturas", icon: CreditCard },
  { to: "/assinaturas/financeiro", label: "Financeiro", icon: Receipt },
  { to: "/assinaturas/tenants", label: "Tenant", icon: Layers3 },

];

const seguranca: NavItem[] = [
  { to: "/assinaturas/configuracoes", label: "Configurações", icon: Settings },
];

const LABELS: Record<string, string> = {
  admin: "Trixus Admin",
  empresas: "Clientes",
  tenants: "Tenant",
  "controle-tenants": "Controle de Tenants",
  produtos: "Produtos",
  planos: "Planos",
  assinaturas: "Assinaturas",
  financeiro: "Financeiro",
  suporte: "Suporte",
  licencas: "Licenças",
  logs: "Logs",
  auditoria: "Auditoria",
  monitoramento: "Monitoramento",
  configuracoes: "Configurações",
};

function useBreadcrumbs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const parts = pathname.split("/").filter(Boolean);
  const crumbs: { href: string; label: string }[] = [];
  let acc = "";
  for (const part of parts) {
    acc += "/" + part;
    crumbs.push({ href: acc, label: LABELS[part] ?? decodeURIComponent(part) });
  }
  return crumbs;
}

const SIDEBAR_KEY = "trixus.admin.sidebar.collapsed";
function useSidebar() {
  const [collapsed, setCollapsed] = React.useState(false);
  React.useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_KEY) === "1") setCollapsed(true);
    } catch {
      // localStorage may be unavailable in restricted browser contexts.
    }
  }, []);
  const toggle = React.useCallback(() => {
    setCollapsed((v) => {
      const next = !v;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        // Keep the in-memory state even when persistence is unavailable.
      }
      return next;
    });
  }, []);
  return { collapsed, toggle };
}

function NavLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const origin=useRouterState({select:s=>pageNavigationOrigin(s.location.state)});
  const Icon = item.icon;
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <Link
      to={item.to}
      state={navigationOriginState("sidebar")}
      activeOptions={{ exact: true }}
      onClick={(event) => {
        if (isCurrentAdminNavRoute(pathname, item.to) && origin === "sidebar") event.preventDefault();
        onNavigate?.();
      }}
      title={collapsed ? item.label : undefined}
      className={`group relative flex items-center rounded-lg text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground data-[status=active]:bg-surface-2 data-[status=active]:text-foreground ${
        collapsed ? "h-9 w-9 justify-center" : "gap-3 px-3 py-2"
      }`}
    >
      <span
        className={`absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r bg-accent opacity-0 transition-opacity group-data-[status=active]:opacity-100 ${
          collapsed ? "-left-2" : ""
        }`}
      />
      <Icon className="h-4 w-4 shrink-0" />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );
}

function NavSection({
  title,
  items,
  collapsed,
  onNavigate,
}: {
  title: string;
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <div className={collapsed ? "flex flex-col items-center gap-0.5" : "space-y-0.5"}>
      {!collapsed && (
        <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
          {title}
        </p>
      )}
      {collapsed && <div className="my-2 h-px w-6 bg-border" />}
      {items.map((i) => (
        <NavLink key={i.to} item={i} collapsed={collapsed} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

function Sidebar({ collapsed }: { collapsed: boolean }) {
  return (
    <aside
      className={`hidden h-dvh shrink-0 self-start border-r border-border bg-surface-1 transition-[width] duration-200 ease-out lg:sticky lg:top-0 lg:flex lg:flex-col ${
        collapsed ? "w-14" : "w-64"
      }`}
    >
      <div
        className={`flex h-14 shrink-0 items-center border-b border-border ${collapsed ? "justify-center" : "px-4"}`}
      >
        <Link to="/admin" className="flex items-center gap-2">
          <div className="relative">
            <LogoMark size={36} />
            <span className="absolute -bottom-1 -right-1 flex h-3 w-3 items-center justify-center rounded-full bg-accent text-[8px] font-bold text-accent-foreground ring-2 ring-surface-1">
              ★
            </span>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight tracking-tight">Trixus</div>
              <div className="text-[10px] uppercase tracking-widest text-accent">Admin</div>
            </div>
          )}
        </Link>
      </div>
      <nav
        className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-3 ${collapsed ? "px-2" : "px-3"}`}
      >
        <NavSection title="Negócio" items={negocioNav} collapsed={collapsed} />
      </nav>
      <div className={`shrink-0 border-t border-border py-3 ${collapsed ? "px-2" : "px-3"}`}>
        <NavSection title="Sistema" items={seguranca} collapsed={collapsed} />
      </div>
    </aside>
  );
}

function UserMenu() {
  const user = useSession((s) => s.user);
  const logout = useSession((s) => s.logout);
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const [passwordOpen, setPasswordOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    function on(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", on);
    return () => document.removeEventListener("mousedown", on);
  }, []);
  return (
    <>
      <div ref={ref} className="relative">
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 rounded-lg border border-border bg-surface-1 px-2 py-1 pr-3 transition hover:bg-surface-2"
        >
          <Avatar name={user?.nome ?? "?"} size={26} />
          <span className="hidden text-sm font-medium sm:inline">
            {user?.nome?.split(" ")[0] ?? "Owner"}
          </span>
        </button>
        {open && (
          <div className="absolute right-0 top-full mt-2 w-64 origin-top-right animate-scale-in rounded-xl border border-border bg-popover p-1.5 shadow-elevated">
            <div className="border-b border-border px-3 py-2.5">
              <div className="text-sm font-medium">{user?.nome}</div>
              <div className="truncate text-xs text-muted-foreground">{user?.email}</div>
              <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                <ShieldCheck className="h-3 w-3" /> {user ? ROLE_META[user.role].label : ""}
              </div>
            </div>
            <ThemeModeMenuItem />
            <button
              onClick={() => {
                setOpen(false);
                setPasswordOpen(true);
              }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground transition hover:bg-surface-2"
            >
              <KeyRound className="h-4 w-4" /> Alterar senha
            </button>
            <div className="my-1 h-px bg-border" />
            <button
              onClick={() => {
                logout();
                navigate({ to: "/login" });
              }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-destructive transition hover:bg-destructive/10"
            >
              <LogOut className="h-4 w-4" /> Sair da plataforma
            </button>
          </div>
        )}
      </div>
      <ChangePlatformPasswordModal
        open={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        onSessionRevoked={() => {
          clearTrixusApiSession();
          logout();
          navigate({ to: "/login" });
        }}
      />
    </>
  );
}

function ChangePlatformPasswordModal({
  open,
  onClose,
  onSessionRevoked,
}: {
  open: boolean;
  onClose: () => void;
  onSessionRevoked: () => void;
}) {
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [requiredErrors, setRequiredErrors] = React.useState({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });

  React.useEffect(() => {
    if (open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setRequiredErrors({ currentPassword: false, newPassword: false, confirmPassword: false });
    setSubmitting(false);
  }, [open]);

  const close = React.useCallback(() => {
    if (!submitting) onClose();
  }, [onClose, submitting]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextRequiredErrors = {
      currentPassword: !currentPassword,
      newPassword: !newPassword,
      confirmPassword: !confirmPassword,
    };
    if (Object.values(nextRequiredErrors).some(Boolean)) {
      setRequiredErrors(nextRequiredErrors);
      showRequiredFieldsToast([
        ...(nextRequiredErrors.currentPassword ? ["Senha atual"] : []),
        ...(nextRequiredErrors.newPassword ? ["Nova senha"] : []),
        ...(nextRequiredErrors.confirmPassword ? ["Confirmar nova senha"] : []),
      ]);
      return;
    }
    if (newPassword.length < 6) {
      return void toast.error("A nova senha deve ter ao menos 6 caracteres.");
    }
    if (newPassword === currentPassword) {
      return void toast.error("A nova senha deve ser diferente da senha atual.");
    }
    if (newPassword !== confirmPassword) {
      return void toast.error("A confirmação da nova senha não confere.");
    }

    setSubmitting(true);
    try {
      await platformApi.changeOwnPassword({ currentPassword, newPassword, confirmPassword });
      toast.success("Senha alterada. Entre novamente para continuar.");
      onSessionRevoked();
    } catch (error) {
      toast.error((error as Error).message || "Não foi possível alterar a senha.");
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Alterar senha"
      description="A alteração encerra todas as sessões abertas."
      size="sm"
      dismissible={!submitting}
      initialFocus="#platform-current-password"
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={close} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="platform-password-form" disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Alterar senha
          </Button>
        </>
      }
    >
      <form id="platform-password-form" className="space-y-3" onSubmit={submit} noValidate>
        <Field label="Senha atual *">
          <PlatformPasswordInput
            id="platform-current-password"
            value={currentPassword}
            onChange={(value) => {
              setCurrentPassword(value);
              if (value) setRequiredErrors((current) => ({ ...current, currentPassword: false }));
            }}
            autoComplete="current-password"
            invalid={requiredErrors.currentPassword}
          />
        </Field>
        <Field label="Nova senha *" hint="Use pelo menos 6 caracteres.">
          <PlatformPasswordInput
            id="platform-new-password"
            value={newPassword}
            onChange={(value) => {
              setNewPassword(value);
              if (value) setRequiredErrors((current) => ({ ...current, newPassword: false }));
            }}
            autoComplete="new-password"
            invalid={requiredErrors.newPassword}
          />
        </Field>
        <Field label="Confirmar nova senha *">
          <PlatformPasswordInput
            id="platform-confirm-password"
            value={confirmPassword}
            onChange={(value) => {
              setConfirmPassword(value);
              if (value) setRequiredErrors((current) => ({ ...current, confirmPassword: false }));
            }}
            autoComplete="new-password"
            invalid={requiredErrors.confirmPassword}
          />
        </Field>
      </form>
    </Modal>
  );
}

function PlatformPasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  invalid = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  invalid?: boolean;
}) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        maxLength={72}
        aria-invalid={invalid}
        className={`pr-11 ${requiredFieldClassName(invalid)}`}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        aria-pressed={visible}
        className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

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
        className="hidden h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-2 hover:text-foreground lg:flex"
        aria-label="Alternar sidebar"
      >
        <PanelLeftClose className="h-4 w-4" />
      </button>
      <nav className="hidden min-w-0 flex-1 items-center gap-1.5 text-sm text-muted-foreground md:flex">
        <span className="inline-flex items-center gap-1 rounded-md bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-accent">
          <ShieldCheck className="h-3 w-3" /> Plataforma
        </span>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <React.Fragment key={c.href}>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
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
        <span className="truncate text-sm font-semibold">Trixus Admin</span>
      </div>

      <button className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground">
        <Bell className="h-4 w-4 shrink-0" />
        <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent animate-pulse-ring" />
      </button>
      <UserMenu />
    </header>
  );
}

function MobileNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  React.useEffect(() => {
    if (!open) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    document.documentElement.style.overscrollBehavior = "none";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.documentElement.style.overscrollBehavior = previousOverscroll;
    };
  }, [open]);

  const closeFromNavigation = React.useCallback(() => onClose(), [onClose]);

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Fechar menu"
          className="fixed inset-0 z-[190] bg-black/45 backdrop-blur-[1px] lg:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-[200] flex w-72 max-w-[86vw] flex-col border-r border-border bg-surface-1 shadow-2xl transition-transform duration-200 lg:hidden ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
          <Link
            to="/admin"
            className="flex items-center gap-2"
            onClick={(event) => {
              if (isCurrentAdminNavRoute(pathname, "/admin")) event.preventDefault();
              closeFromNavigation();
            }}
          >
            <LogoMark size={36} />
            <span className="text-sm font-semibold tracking-tight">Trixus Admin</span>
          </Link>
          <CloseButton onClick={onClose} aria-label="Fechar menu" />
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
          <NavSection
            title="Negócio"
            items={negocioNav}
            collapsed={false}
            onNavigate={closeFromNavigation}
          />
        </nav>
        <div className="shrink-0 border-t border-border px-3 py-3">
          <NavSection
            title="Sistema"
            items={seguranca}
            collapsed={false}
            onNavigate={closeFromNavigation}
          />
        </div>
      </aside>
    </>
  );
}

function useAdminGate() {
  const navigate = useNavigate();
  const user = useSession((s) => s.user);
  const hydrated = useSession((s) => s.hydrated);
  React.useEffect(() => {
    if (!hydrated) return;
    if (!user) navigate({ to: "/login" });
    else if (user.role !== "super_admin") navigate({ to: "/" });
  }, [user, hydrated, navigate]);
  return hydrated && user?.role === "super_admin";
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const authorized = useAdminGate();
  const { collapsed, toggle } = useSidebar();
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isNavigating = useRouterState({ select: (s) => s.isLoading || s.isTransitioning });
  if (!authorized) return null;
  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <TopProgress active={isNavigating} />
      <Sidebar collapsed={collapsed} />
      <div className={SHELL_COLUMN_CLASS}>
        <OfflineBanner />
        <Topbar onToggleSidebar={toggle} onOpenMobileNav={() => setMobileNavOpen(true)} />
        <main
          key={pathname}
          className={SHELL_SCROLL_CONTENT_CLASS}
        >
          {children}
        </main>
        <MobileNav open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      </div>
    </div>
  );
}

export function AdminContainer({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`${PAGE_WIDTH_CLASS} ${PAGE_VERTICAL_CLASS} ${className}`}
    >
      {children}
    </div>
  );
}
