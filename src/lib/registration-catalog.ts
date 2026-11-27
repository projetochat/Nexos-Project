import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { canAccessCentralRoute, hasCentralAccess } from "./central-module";
import { sharedRegistrationSourcePath } from "./registration-route-paths";
export type RegistrationModule = "chat" | "tickets" | "subscriptions" | "telemetry";
export type RegistrationModules = {
  chat?: boolean;
  campaigns?: boolean;
  tickets?: boolean;
  subscriptions?: boolean;
  telemetry?: boolean;
};
export function isChatOnlyTenant(
  modules: RegistrationModules,
  permissions: readonly string[] = [],
) {
  return (
    modules.chat === true &&
    !modules.tickets &&
    !modules.telemetry &&
    !modules.subscriptions &&
    !permissions.includes("central.access")
  );
}
export type RegistrationEntry = {
  title: string;
  description: string;
  to: string;
  permissions: readonly string[];
  icon: string;
  search?: { tab?: "products" | "plans"; module?: "CHAT" | "TICKET" };
};
export const REGISTRATION_GROUPS: ReadonlyArray<{
  id: string;
  title: string;
  description: string;
  icon: string;
  module?: RegistrationModule;
  entries: readonly RegistrationEntry[];
}> = [
  {
    id: "general",
    title: "Geral",
    description: "Cadastros compartilhados pela sua empresa.",
    icon: "database",
    entries: [
      {
        title: "Clientes",
        description: "Clientes, filiais e departamentos de clientes.",
        to: "/cadastros/clientes",
        permissions: ["contacts.read"],
        icon: "building",
      },
      {
        title: "Contatos",
        description: "Pessoas e seus vínculos com os clientes.",
        to: "/cadastros/contatos",
        permissions: ["contacts.read"],
        icon: "contacts",
      },
      {
        title: "Departamentos",
        description: "Organize os departamentos internos.",
        to: "/cadastros/departamentos",
        permissions: ["departments.read"],
        icon: "network",
      },
      {
        title: "Usuários/Atendentes",
        description: "Usuários e acessos à sua empresa.",
        to: "/cadastros/atendentes",
        permissions: ["users.read"],
        icon: "users",
      },
      {
        title: "Perfis de Acesso",
        description: "Permissões e perfis dos usuários.",
        to: "/cadastros/perfis-acesso",
        permissions: ["roles.read"],
        icon: "shield",
      },
    ],
  },
  {
    id: "chat",
    title: "Chat",
    description: "Cadastros do atendimento por chat.",
    icon: "chat",
    module: "chat",
    entries: [
      {
        title: "Instâncias",
        description: "Gerencie as conexões de atendimento.",
        to: "/cadastros/instancias",
        permissions: ["connections.read"],
        icon: "wifi",
      },
      {
        title: "Etiquetas",
        description: "Classifique contatos e conversas.",
        to: "/cadastros/etiquetas",
        permissions: ["chat.tags.read"],
        icon: "tag",
      },
      {
        title: "Mensagens Rápidas",
        description: "Cadastre respostas para o atendimento.",
        to: "/cadastros/mensagens-rapidas",
        permissions: ["chat.quick_replies.read"],
        icon: "message",
      },
      {
        title: "Gerenciar Grupos",
        description: "Gerencie grupos e participantes.",
        to: "/cadastros/gerenciar-grupos",
        permissions: ["groups.read"],
        icon: "user-group",
      },
      {
        title: "Fluxo de Bot",
        description: "Acesse os fluxos de atendimento.",
        to: "/cadastros/fluxo-bot",
        permissions: ["bot_flows.read"],
        icon: "bot",
      },
      {
        title: "Automações",
        description: "Acesse as regras de automação do Chat.",
        to: "/cadastros/automacoes",
        permissions: ["automations.read"],
        icon: "workflow",
      },
      {
        title: "Agente de IA",
        description: "Acesse a configuração do agente.",
        to: "/cadastros/agente-ia",
        permissions: ["ai_agents.read"],
        icon: "sparkles",
      },
    ],
  },
  {
    id: "tickets",
    title: "Chamados",
    description: "Cadastros do módulo Chamados.",
    icon: "ticket",
    module: "tickets",
    entries: [
      {
        title: "Agente de IA",
        description: "Configure conexões e agentes de IA para Chamados.",
        to: "/chamados/agente-ia",
        permissions: ["ai_agents.read"],
        icon: "sparkles",
      },
    ],
  },
  {
    id: "subscriptions",
    title: "Assinaturas",
    description: "Cadastros comerciais da sua empresa.",
    icon: "subscriptions",
    module: "subscriptions",
    entries: [
      {
        title: "Produtos",
        description: "Cadastre produtos e serviços.",
        to: "/cadastros/assinaturas-produtos",
        permissions: ["subscriptions.products.read"],
        icon: "package",
      },
      {
        title: "Planos",
        description: "Organize os planos comerciais.",
        to: "/cadastros/assinaturas-planos",
        permissions: ["subscriptions.plans.read"],
        icon: "clipboard-pen",
      },
    ],
  },
];
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
export function registrationGroups(
  permissions: readonly string[] = [],
  modules: RegistrationModules = {},
  query = "",
) {
  const rootProducts = canAccessCentralRoute("/assinaturas/produtos", permissions);
  const granted = new Set(permissions),
    term = normalize(query);
  return REGISTRATION_GROUPS.filter(
    (group) =>
      !group.module ||
      modules[group.module] === true ||
      (group.id === "subscriptions" && rootProducts),
  )
    .map((group) => ({
      ...group,
      entries: group.entries
        .filter(
          (entry) =>
            !(entry.to === "/cadastros/automacoes" && !hasCentralAccess(permissions)) &&
            !(entry.to === "/cadastros/clientes" && isChatOnlyTenant(modules, permissions)) &&
            ((entry.to === "/cadastros/assinaturas-produtos" && rootProducts) ||
              ((!group.module || modules[group.module] === true) &&
                entry.permissions.every((permission) => granted.has(permission)))) &&
            (!term ||
              searchTextMatches(
                normalize(`${group.title} ${entry.title} ${entry.description}`),
                term,
              )),
        )
        .map((entry) =>
          entry.to === "/cadastros/atendentes" && isChatOnlyTenant(modules, permissions)
            ? { ...entry, title: "Atendentes" }
            : entry,
        ),
    }))
    .filter((group) => group.entries.length > 0);
}
export function canAccessRegistrations(
  permissions: readonly string[] = [],
  modules: RegistrationModules = {},
) {
  return registrationGroups(permissions, modules).length > 0;
}
/** The Chat wizard cannot block shared registrations or other modules. */
export function isIndependentRegistrationRoute(path: string) {
  const base = sharedRegistrationSourcePath(path.split("?", 1)[0]);
  return (
    [
      "/configuracoes/geral",
      "/configuracoes/chamados",
      "/configuracoes/telemetria",
      "/configuracoes/assinaturas",
      "/configuracoes",
      "/configuracoes/plataforma",
      "/configuracoes/dicionario-elementos",
      "/configuracoes/controle-numeracao-chat",
      "/configuracoes/controle-numeracao-chamados",
    ].includes(base) ||
    base === "/telemetria/clientes" ||
    [
      "/dashboard-chamados",
      "/dashboard-assinaturas",
      "/cadastros",
      "/clientes",
      "/contatos",
      "/atendentes",
      "/perfis",
      "/departamentos",
      "/agente-ia",
      "/chamados",
      "/assinaturas",
    ].some((p) => base === p || base.startsWith(p + "/")) ||
    [
      "/configuracoes/empresa",
      "/configuracoes/empresas",
      "/configuracoes/empresas-financeiro",
      ...[
        "padrao-cadastros",
        "campos-adicionais",
        "menu",
        "permissoes",
        "dicionario-elementos",
      ].map((context) => `/configuracoes/empresas-${context}`),
      "/configuracoes/padrao-cadastros",
      "/configuracoes/campos-contato",
      "/configuracoes/integracoes-telemetria",
      "/configuracoes/eventos-telemetria",
      "/configuracoes/controle-numeracao",
    ].includes(base)
  );
}
