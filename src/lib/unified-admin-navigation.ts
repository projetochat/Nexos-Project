import { canAccessTenantRoute, type SessionUser } from "./session";

export type UnifiedCentralSession = Pick<SessionUser, "id" | "nome" | "role">;
/** Presentation data only. The session coordinator validates and owns the credentials. */
export type UnifiedOperationalContext = {
  userId: string;
  tenantId: string;
  tenantName: string;
  membershipId: string;
  permissions: string[];
  modules: { chat: boolean; campaigns: boolean; tickets: boolean };
};
export type UnifiedNavigationItem = { to: string; label: string; icon: string };
export type UnifiedNavigationGroup = { title: string; items: UnifiedNavigationItem[] };

const operationalGroups: UnifiedNavigationGroup[] = [
  {
    title: "Operação",
    items: [
      { to: "/chat", label: "Chat", icon: "MessagesSquare" },
      { to: "/cadastros/contatos", label: "Contatos", icon: "Users" },
      { to: "/chat/grupos", label: "Gerenciar Grupos", icon: "UsersRound" },
      { to: "/chat/historico-conversas", label: "Histórico de Conversas", icon: "History" },
      { to: "/cadastros/clientes", label: "Clientes", icon: "Building2" },
      { to: "/chamados", label: "Chamados", icon: "Ticket" },
    ],
  },
  {
    title: "Administração",
    items: [
      { to: "/cadastros/atendentes", label: "Usuários/Atendentes", icon: "Headset" },
      { to: "/cadastros/perfis-acesso", label: "Perfil de Acesso", icon: "ShieldCheck" },
      { to: "/cadastros/departamentos", label: "Departamentos", icon: "Network" },
      { to: "/chat/etiquetas", label: "Etiquetas", icon: "Tag" },
      { to: "/chat/mensagens-rapidas", label: "Mensagens Rápidas", icon: "Zap" },
      { to: "/chat/agendamentos", label: "Agendamentos", icon: "CalendarClock" },
      { to: "/chat/campanhas", label: "Campanhas", icon: "Megaphone" },
    ],
  },
  {
    title: "Canais",
    items: [
      { to: "/chat/instancias", label: "Instâncias", icon: "Wifi" },
      { to: "/chat/fluxo-bot", label: "Fluxo de Bot", icon: "Bot" },
      { to: "/chat/automacoes", label: "Automações", icon: "Workflow" },
      { to: "/cadastros/agentes-ia", label: "Agente de IA", icon: "Sparkles" },
    ],
  },
];

export function canPresentUnifiedAdmin(
  enabled: boolean,
  centralSession: UnifiedCentralSession | null,
  operationalContext: UnifiedOperationalContext | null,
) {
  return Boolean(
    enabled &&
    centralSession?.role === "super_admin" &&
    centralSession.id &&
    operationalContext?.userId === centralSession.id &&
    operationalContext.tenantId &&
    operationalContext.membershipId &&
    operationalContext.tenantId !== "platform",
  );
}

export function unifiedAdminNavigation(
  context: UnifiedOperationalContext,
): UnifiedNavigationGroup[] {
  const visible = operationalGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        canAccessTenantRoute(item.to, context.permissions, context.modules),
      ),
    }))
    .filter((group) => group.items.length > 0);
  return [
    { title: "", items: [{ to: "/", label: "Dashboard", icon: "LayoutDashboard" }] },
    ...visible,
    {
      title: "Controle de Assinaturas",
      items: [
        { to: "/cadastros/clientes", label: "Clientes", icon: "Building2" },
        { to: "/cadastros/assinaturas-produtos", label: "Produtos", icon: "Package" },
        { to: "/assinaturas/planos", label: "Planos", icon: "Package" },
        { to: "/assinaturas", label: "Assinaturas", icon: "CreditCard" },
        { to: "/assinaturas/financeiro", label: "Financeiro das Assinaturas", icon: "Receipt" },
        { to: "/assinaturas/tenants", label: "Tenants", icon: "Layers3" },
      ],
    },
  ];
}
