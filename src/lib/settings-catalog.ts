import { LEGACY_SETTINGS_CONTEXTS, settingsDestination } from "./settings-route-context";
import { hasCentralAccess } from "./central-module";
export type SettingsContext = {
  id: string;
  title: string;
  description: string;
  to: string;
  search?: Record<string, string>;
  icon: string;
};
type SettingsUser = { roleKey?: string; permissions?: readonly string[] };
type Modules = Partial<Record<"chat" | "tickets" | "telemetry" | "subscriptions", boolean>>;
export function settingsGroups(
  user: SettingsUser | null | undefined,
  modules: Modules = {},
  query = "",
) {
  if (!user || user.roleKey === "customer_portal") return [];
  const permissions = user.permissions ?? [];
  const manage = permissions.includes("settings.manage");
  const central =
    hasCentralAccess(permissions, user.roleKey) && permissions.includes("platform.settings.update");
  const root = hasCentralAccess(permissions, user.roleKey);
  const general: SettingsContext[] = [];
  const chat: SettingsContext[] = [];
  const tickets: SettingsContext[] = [];
  const telemetry: SettingsContext[] = [];
  const subscriptions: SettingsContext[] = [];
  if (manage) {
    general.push({
      id: "case",
      title: "Padrão de Cadastros",
      description: "Apresentação dos textos cadastrados.",
      to: "/configuracoes/empresas-padrao-cadastros",
      icon: "text",
    });
    general.push({
      id: "fields",
      title: "Campos Adicionais",
      description: "Campos personalizados dos contatos.",
      to: "/configuracoes/empresas-campos-adicionais",
      icon: "fields",
    });
    general.push({
      id: "variables",
      title: "Variáveis",
      description: "Variáveis utilizadas nas mensagens.",
      to: "/configuracoes/variaveis",
      icon: "braces",
    });
    if (root)
      general.push({
        id: "dictionary",
        title: "Dicionário de Elementos",
        description: "Referência visual dos componentes do sistema.",
        to: "/configuracoes/empresas-dicionario-elementos",
        icon: "book",
      });
    if (root)
      general.push({
        id: "table-dictionary",
        title: "Dicionário de Tabelas",
        description: "Tabelas, campos, relacionamentos e telas do sistema.",
        to: "/configuracoes/empresas-dicionario-tabelas",
        icon: "book",
      });
  }
  if (modules.chat && permissions.includes("chat.configure")) {
    chat.push(
      {
        id: "chat-parameters",
        title: "Parâmetros Gerais",
        description: "Parâmetros gerais do Chat, incluindo a impressão de conversas.",
        to: "/configuracoes/chat-parametros",
        icon: "settings",
      },
      {
        id: "chat-numbering",
        title: "Numeração do Chat",
        description: "Formato dos protocolos das conversas.",
        to: "/configuracoes/controle-numeracao-chat",
        icon: "number",
      },
      {
        id: "chat-filters",
        title: "Filtros do Chat",
        description: "Filtros disponíveis na lista de conversas da empresa.",
        to: "/configuracoes/filtros-chat",
        icon: "list",
      },
      {
        id: "waiting",
        title: "Clientes em Espera",
        description: "Tempos de espera e alertas de conversas sem resposta.",
        to: "/configuracoes/chat",
        search: { tab: "waiting" },
        icon: "bell",
      },
      {
        id: "queues",
        title: "Filas do Chat",
        description: "Organização e apresentação das filas de atendimento.",
        to: "/configuracoes/chat",
        search: { tab: "queues" },
        icon: "list",
      },
    );
    chat.push({
      id: "notifications",
      title: "Notificações",
      description: "Contas SMTP e preferências dos avisos de agendamentos.",
      to: "/configuracoes/chat",
      search: { tab: "notifications" },
      icon: "bell",
    });
    if (root)
      chat.push({
        id: "channels",
        title: "Integrações do Chat",
        description: "Canais de atendimento e disponibilidade das integrações.",
        to: "/configuracoes/integracoes",
        icon: "plug",
      });
  }
  if (modules.tickets && permissions.includes("tickets.configure"))
    tickets.push({
      id: "ticket-numbering",
      title: "Numeração de Chamados",
      description: "Formato dos protocolos de chamados.",
      to: "/configuracoes/controle-numeracao-chamados",
      icon: "number",
    });
  if (modules.telemetry && permissions.includes("telemetry.settings.configure"))
    telemetry.push(
      {
        id: "telemetry-integrations",
        title: "Integrações de Telemetria",
        description: "Configurações de conexão com Getrak e System Sat / SSX.",
        to: "/configuracoes/integracoes-telemetria",
        icon: "plug",
      },
      {
        id: "telemetry-events",
        title: "Eventos e alertas",
        description: "Classificação, sonorização e regras dos eventos.",
        to: "/configuracoes/eventos-telemetria",
        icon: "list-checks",
      },
    );
  if (manage)
    general.push({
      id: "menu",
      title: "Configuração de Menu",
      description: "Organize o menu compartilhado da empresa.",
      to: "/configuracoes/empresas-menu",
      icon: "settings",
    });
  if (root && modules.subscriptions && central) {
    if (central)
      subscriptions.push({
        id: "platform",
        title: "Configuração da Plataforma",
        description: "Parâmetros gerais da plataforma.",
        to: "/configuracoes/plataforma",
        icon: "settings",
      });
    for (const [id, title, description, _permission, icon] of [
      [
        "licencas",
        "Licenças",
        "Planos, assinaturas e uso das tenants.",
        "platform.plans.read",
        "key",
      ],
      [
        "monitoramento",
        "Monitoramento",
        "Saúde e disponibilidade da plataforma.",
        "platform.system.health.read",
        "activity",
      ],
      ["log", "Log", "Eventos técnicos da plataforma.", "platform.audit.read", "file"],
      [
        "auditoria",
        "Auditoria",
        "Histórico das ações administrativas.",
        "platform.audit.read",
        "shield",
      ],
    ])
      subscriptions.push({
        id,
        title,
        description,
        to: (
          {
            licencas: "/configuracoes/licencas",
            monitoramento: "/configuracoes/monitoramento",
            log: "/configuracoes/logs",
            auditoria: "/configuracoes/auditoria",
          } as Record<string, string>
        )[id],
        icon,
      });
  }
  const generalOrder: Record<string, number> = { menu: 0, case: 1, fields: 2 };
  general.sort((a, b) => (generalOrder[a.id] ?? 3) - (generalOrder[b.id] ?? 3));
  const needle = query
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
  return [
    {
      id: "general",
      title: "Geral",
      description: "Configurações Gerais.",
      icon: "settings",
      entries: general,
    },
    {
      id: "chat",
      title: "Chat",
      description: "Configurações do Módulo Chat.",
      icon: "chat",
      entries: chat,
    },
    {
      id: "tickets",
      title: "Chamados",
      description: "Configurações do Módulo Chamados.",
      icon: "ticket",
      entries: tickets,
    },
    {
      id: "telemetry",
      title: "Telemetria",
      description: "Configurações do Módulo Telemetria.",
      icon: "activity",
      entries: telemetry,
    },
    {
      id: "subscriptions",
      title: "Assinaturas",
      description: "Configurações do Módulo Assinaturas.",
      icon: "credit",
      entries: subscriptions,
    },
  ]
    .map((group) => ({
      ...group,
      entries: group.entries
        .map((entry) => {
          const context = LEGACY_SETTINGS_CONTEXTS[entry.to];
          return context
            ? { ...entry, ...settingsDestination(context.section, context.tab) }
            : entry;
        })
        .filter((entry) =>
          `${entry.title} ${entry.description} ${group.title}`
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .toLowerCase()
            .includes(needle),
        ),
    }))
    .filter((group) => group.entries.length);
}
/** Exact legacy settings contexts: the launcher never bypasses module admission. */
export function settingsContextUnavailable(
  path: string,
  search: { module?: string },
  modules: Modules,
) {
  const chat =
    [
      "/configuracoes/filtros-chat",
      "/configuracoes/chat-impressao",
      "/configuracoes/chat-parametros",
      "/configuracoes/controle-numeracao-chat",
      "/configuracoes/chat",
      "/configuracoes/integracoes",
    ].includes(path) ||
    (path === "/configuracoes/controle-numeracao" && search.module === "CHAT");
  const tickets =
    path === "/configuracoes/chamados" ||
    path === "/configuracoes/controle-numeracao-chamados" ||
    (path === "/configuracoes/controle-numeracao" && search.module === "TICKET");
  return (
    (chat && !modules.chat) ||
    (tickets && !modules.tickets) ||
    (path === "/configuracoes/telemetria" && !modules.telemetry) ||
    (path === "/configuracoes/assinaturas" && !modules.subscriptions)
  );
}
