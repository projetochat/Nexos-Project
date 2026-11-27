import {
  apiRequest,
  organizationApi,
  operationsApi,
  ticketApi,
  REGISTRATION_CASE_KEYS,
  type ApiRegistrationCaseKey,
} from "./trixus-api";
import { getChatFilterSettings, saveChatFilterSettings } from "./chat-filter-configuration";
import { captureUnifiedSessionRequestGuard } from "./unified-session-runtime";
import { DEFAULT_DASHBOARD_COMPONENTS, DASHBOARD_NATIVE_REVISION } from "./dashboard-components";
import { platformDashboardApi } from "./platform-dashboard-api";
import { subscriptionsApi } from "@/modules/subscriptions/api";
import { defaultSubscriptionComponents } from "@/modules/subscriptions/dashboard-model";
import {
  defaultTicketComponents,
  ticketWidgetsFromComponents,
} from "@/modules/tickets/dashboard-components";
import { telemetryManagementApi } from "@/modules/telemetry/api";
import { hasCentralAccess } from "./central-module";
import { taskManagementApi, type TaskSettings } from "./task-management";

export type RestoreModules = {
  chat: boolean;
  tickets: boolean;
  telemetry: boolean;
  subscriptions: boolean;
};
export type RestoreScope = "general" | keyof RestoreModules;
export type RestoreIdentity = {
  id: string;
  empresaId: string;
  roleKey?: string;
  permissions?: readonly string[];
};
type Authorization = {
  user: { id: string };
  tenant: { id: string };
  permissions: string[];
  portalAccess?: unknown;
};
type ProtocolToken = {
  expectedPeriodKey: string;
  expectedSequenceState: string;
  nextSequence: number;
};
type ProtocolSnapshot = { module: "CHAT" | "TICKET"; restoreDefaults?: ProtocolToken };
export type GeneralRestoreDependencies = {
  guard: () => () => void;
  authorization: () => Promise<Authorization>;
  entitlements: () => Promise<{ tenantId: string; features: Record<string, boolean> }>;
  companyTimezone: () => Promise<{ timezone: string }>;
  masterCapabilities: typeof organizationApi.userCapabilities;
  updateCompanyTimezone: typeof organizationApi.updateCompany;
  taskCapabilities: typeof taskManagementApi.capabilities;
  taskSettings: typeof taskManagementApi.settings;
  updateTaskSettings: typeof taskManagementApi.updateSettings;
  menu: typeof organizationApi.menu;
  updateMenu: typeof organizationApi.updateMenu;
  chatFilters: typeof getChatFilterSettings;
  saveChatFilters: typeof saveChatFilterSettings;
  registrationCase: typeof organizationApi.registrationCaseSettings;
  updateRegistrationCase: typeof organizationApi.updateRegistrationCase;
  protocols: () => Promise<ProtocolSnapshot[]>;
  restoreProtocol: (body: {
    module: "CHAT" | "TICKET";
    expectedPeriodKey: string;
    expectedSequenceState: string;
  }) => Promise<unknown>;
  chatDashboard: typeof operationsApi.dashboardConfiguration;
  saveChatDashboard: typeof operationsApi.updateDashboardConfiguration;
  ticketDashboard: typeof ticketApi.dashboardConfiguration;
  saveTicketDashboard: typeof ticketApi.saveDashboardConfiguration;
  subscriptionDashboard: typeof subscriptionsApi.dashboardConfiguration;
  saveSubscriptionDashboard: typeof subscriptionsApi.saveDashboardConfiguration;
  telemetryDashboard: typeof telemetryManagementApi.configuration;
  saveTelemetryDashboard: typeof telemetryManagementApi.saveConfiguration;
  adminDashboard: typeof platformDashboardApi.configuration;
  saveAdminDashboard: typeof platformDashboardApi.updateConfiguration;
  adminDefaults: () => Promise<import("./platform-dashboard-api").PlatformDashboardConfiguration>;
};
const defaults: GeneralRestoreDependencies = {
  guard: captureUnifiedSessionRequestGuard,
  authorization: () => apiRequest<Authorization>("/auth/me"),
  entitlements: organizationApi.entitlements,
  // Dedicated read-only endpoint: GET /company may materialize legacy technical email.
  masterCapabilities: () => organizationApi.userCapabilities(),
  companyTimezone: () => apiRequest<{ timezone: string }>("/company/timezone"),
  updateCompanyTimezone: organizationApi.updateCompany,
  taskCapabilities: taskManagementApi.capabilities,
  taskSettings: taskManagementApi.settings,
  updateTaskSettings: taskManagementApi.updateSettings,
  menu: organizationApi.menu,
  updateMenu: organizationApi.updateMenu,
  chatFilters: getChatFilterSettings,
  saveChatFilters: saveChatFilterSettings,
  registrationCase: organizationApi.registrationCaseSettings,
  updateRegistrationCase: organizationApi.updateRegistrationCase,
  protocols: () => apiRequest<ProtocolSnapshot[]>("/company/protocols"),
  restoreProtocol: (body) =>
    apiRequest("/company/protocols/restore-defaults", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  chatDashboard: operationsApi.dashboardConfiguration,
  saveChatDashboard: operationsApi.updateDashboardConfiguration,
  ticketDashboard: ticketApi.dashboardConfiguration,
  saveTicketDashboard: ticketApi.saveDashboardConfiguration,
  subscriptionDashboard: subscriptionsApi.dashboardConfiguration,
  saveSubscriptionDashboard: subscriptionsApi.saveDashboardConfiguration,
  telemetryDashboard: telemetryManagementApi.configuration,
  saveTelemetryDashboard: telemetryManagementApi.saveConfiguration,
  adminDashboard: platformDashboardApi.configuration,
  saveAdminDashboard: platformDashboardApi.updateConfiguration,
  adminDefaults: async () => ({
    schemaVersion: 1,
    components: (await import("@/routes/admin.index")).DEFAULT_PLATFORM_DASHBOARD_COMPONENTS.map(
      (item, order) => ({ ...item, order }),
    ),
  }),
};
/** Scope boundary for the confirmation UI: factory defaults apply only to shared tenant preferences. */
export const GENERAL_RESTORE_EXCLUSIONS = Object.freeze([
  "Parâmetros globais da plataforma e configurações de outras empresas não são alterados.",
  "Preferências locais do navegador ou do usuário (tema, sidebar, sons, filas locais e buscas lembradas) não são restauradas.",
  "Cadastros, campos adicionais e seus valores, integrações, eventos, instâncias e seus parâmetros operacionais são preservados.",
  "Perfis e permissões, módulos contratados, limites, credenciais e a conta SMTP padrão são preservados.",
  "Tarefas, entregas, históricos, números emitidos e o próximo sequencial não são apagados ou reiniciados.",
  "Fuso, preferências de tarefas, textos e Dashboard Chat são conferidos novamente antes da gravação, mas suas APIs não oferecem revisão atômica; alterações simultâneas ainda podem disputar a gravação.",
  "Preferências de tarefas são restauradas somente com Chat habilitado e Gestão de Tarefas disponível neste ambiente.",
]);
export type GeneralRestoreStep = Readonly<{ id: string; label: string; consequence: string }>;
export type GeneralRestorePlan = Readonly<{
  steps: readonly GeneralRestoreStep[];
  identity: Readonly<{ id: string; tenantId: string }>;
}>;
export type GeneralRestoreResult = {
  completed: string[];
  pending: string[];
  uncertain?: string;
  message?: string;
};
export class GeneralRestoreFailure extends Error {
  constructor(public readonly result: GeneralRestoreResult) {
    super(result.message || "A restauração foi interrompida.");
    this.name = "GeneralRestoreFailure";
  }
}
type PrivateStep = GeneralRestoreStep & { apply: () => Promise<unknown> };
type PrivatePlan = {
  state: "ready" | "running" | "complete" | "failed";
  steps: PrivateStep[];
  guard: () => void;
  deps: GeneralRestoreDependencies;
  modules: RestoreModules;
  user: RestoreIdentity;
  permissions: string[];
};
const plans = new WeakMap<GeneralRestorePlan, PrivatePlan>();
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const revision = (value: unknown) => {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new Error("Revisão de configuração indisponível. Recarregue antes de restaurar.");
  return Number(value);
};
const modulesFrom = (features: Record<string, boolean>): RestoreModules => ({
  chat: features.chat !== false,
  tickets: features.tickets === true,
  telemetry: features.telemetry === true,
  subscriptions: features.subscriptions === true,
});
function requirePermission(permissions: readonly string[], ...required: string[]) {
  if (required.some((item) => !permissions.includes(item)))
    throw new Error(
      `Seu perfil não possui todas as permissões necessárias: ${required.filter((item) => !permissions.includes(item)).join(", ")}. Nenhuma configuração foi alterada.`,
    );
}
function assertAuthorization(auth: Authorization, user: RestoreIdentity) {
  if (auth.user.id !== user.id || auth.tenant.id !== user.empresaId || auth.portalAccess)
    throw new Error("O contexto de acesso mudou. Reabra a restauração.");
}
/** Reads every scoped configuration and revision before returning a one-use plan. Never writes. */
const sameModules = (a: RestoreModules, b: RestoreModules) =>
  (["chat", "tickets", "telemetry", "subscriptions"] as const).every((key) => a[key] === b[key]);

export async function preflightGeneralSettingsRestore(
  user: RestoreIdentity,
  modules: RestoreModules,
  dependencies: GeneralRestoreDependencies = defaults,
  scope?: RestoreScope,
): Promise<GeneralRestorePlan> {
  if (user.roleKey === "customer_portal" || !user.id || !user.empresaId)
    throw new Error("A restauração exige uma sessão interna da empresa.");
  const guard = dependencies.guard();
  const read = async <T>(operation: () => Promise<T>) => {
    guard();
    const result = await operation();
    guard();
    return result;
  };
  const auth = await read(dependencies.authorization);
  assertAuthorization(auth, user);
  const permissions = auth.permissions;
  const selected = Object.fromEntries(
    Object.entries(modules).map(([key, enabled]) => [key, enabled && (!scope || key === scope)]),
  ) as RestoreModules;
  if (scope && scope !== "general" && !modules[scope])
    throw new Error("Este módulo não está habilitado para a empresa.");
  requirePermission(
    permissions,
    scope
      ? (
          {
            general: "settings.manage",
            chat: "chat.configure",
            tickets: "tickets.configure",
            telemetry: "telemetry.settings.configure",
            subscriptions: "platform.settings.update",
          } as const
        )[scope]
      : "settings.manage",
  );
  if (!scope && selected.chat) {
    requirePermission(permissions, "chat.configure");
    requirePermission(permissions, "dashboard.read");
    requirePermission(permissions, "dashboard.create", "dashboard.update", "dashboard.delete");
  }
  if (!scope && selected.tickets)
    requirePermission(
      permissions,
      "tickets.configure",
      "tickets.dashboard.read",
      "tickets.dashboard.configure",
    );
  if (!scope && selected.subscriptions)
    requirePermission(
      permissions,
      "subscriptions.dashboard.read",
      "subscriptions.dashboard.configure",
    );
  if (!scope && selected.telemetry)
    requirePermission(
      permissions,
      "telemetry.settings.configure",
      "telemetry.dashboard.read",
      "telemetry.dashboard.configure",
    );
  const entitlements = await read(dependencies.entitlements);
  if (
    entitlements.tenantId !== user.empresaId ||
    !sameModules(modulesFrom(entitlements.features), modules)
  )
    throw new Error("Os módulos da empresa mudaram. Recarregue Configurações antes de restaurar.");
  const steps: PrivateStep[] = [];
  const add = (id: string, label: string, consequence: string, apply: PrivateStep["apply"]) =>
    steps.push({ id, label, consequence, apply });
  if (
    (!scope || scope === "general") &&
    (await read(dependencies.masterCapabilities)).capabilities.canAssignAdministratorProfile ===
      true
  ) {
    const timezone = await read(dependencies.companyTimezone);
    if (typeof timezone.timezone !== "string" || !timezone.timezone)
      throw new Error(
        "O fuso horário da empresa está indisponível. Nenhuma configuração foi alterada.",
      );
    add(
      "company:timezone",
      "Fuso horário da empresa",
      "Restaura America/Sao_Paulo para a empresa. Datas e períodos futuros seguem esse fuso; dados cadastrais, históricos e números emitidos são preservados.",
      async () => {
        const current = await read(dependencies.companyTimezone);
        if (current.timezone !== timezone.timezone)
          throw new Error("O fuso horário mudou desde a conferência. Reabra a restauração.");
        return read(() => dependencies.updateCompanyTimezone({ timezone: "America/Sao_Paulo" }));
      },
    );
  }
  if (selected.chat) {
    const capabilities = await read(dependencies.taskCapabilities);
    if (typeof capabilities.enabled !== "boolean")
      throw new Error(
        "Não foi possível conferir a disponibilidade de tarefas. Nenhuma configuração foi alterada.",
      );
    if (capabilities.enabled) {
      requirePermission(permissions, "chat.configure");
      const snapshot = taskSettingsSnapshot(await read(dependencies.taskSettings));
      const factorySettings: TaskSettings = {
        ...TASK_FACTORY_DEFAULTS,
        defaultSmtpAccountId: snapshot.defaultSmtpAccountId,
      };
      add(
        "tasks:settings",
        "Preferências de tarefas e agendamentos",
        "Restaura popup e sino habilitados, WhatsApp e e-mail desabilitados, antecedência zero e fuso America/Sao_Paulo. Preserva a conta SMTP padrão, credenciais, tarefas, entregas e históricos existentes.",
        async () => {
          const currentCapabilities = await read(dependencies.taskCapabilities);
          if (!currentCapabilities.enabled)
            throw new Error("A disponibilidade de tarefas mudou. Reabra a restauração.");
          const current = taskSettingsSnapshot(await read(dependencies.taskSettings));
          if (!same(current, snapshot))
            throw new Error(
              "As preferências de tarefas mudaram desde a conferência. Reabra a restauração.",
            );
          return read(() => dependencies.updateTaskSettings(factorySettings));
        },
      );
    }
  }
  if (!scope || scope === "general") {
    const menu = await read(dependencies.menu);
    if (!menu.canConfigure)
      throw new Error("Seu perfil não pode configurar o menu. Nenhuma configuração foi alterada.");
    const menuRevision = revision(menu.revision);
    add(
      "menu",
      "Menu compartilhado",
      "Remove a organização personalizada e restaura os agrupadores e atalhos padrão da empresa.",
      () => dependencies.updateMenu(null, menuRevision),
    );
    const casing = await read(dependencies.registrationCase);
    const activeCaseKeys = REGISTRATION_CASE_KEYS.filter((key) =>
      key === "ticketTitles"
        ? modules.tickets
        : ["tags", "botFlows", "automations", "aiAgents"].includes(key)
          ? modules.chat
          : true,
    );
    for (const key of activeCaseKeys.filter((key) => casing.values[key]))
      add(
        `case:${key}`,
        `Padrão de Cadastros: ${registrationLabels[key]}`,
        "Desativa a conversão automática de novos textos. Nenhum texto já cadastrado será convertido ou apagado.",
        async () => {
          guard();
          const current = await dependencies.registrationCase();
          guard();
          if (current.values[key] !== casing.values[key])
            throw new Error("O padrão de textos mudou desde a conferência. Reabra a restauração.");
          guard();
          const result = await dependencies.updateRegistrationCase({ key, enabled: false });
          guard();
          return result;
        },
      );
    if (!activeCaseKeys.some((key) => casing.values[key]))
      add(
        "case:unchanged",
        "Padrão de Cadastros",
        "Já está no padrão: sem conversão automática de novos textos. Nenhum texto existente será alterado.",
        async () => undefined,
      );
  }
  if (!scope && hasCentralAccess(permissions, user.roleKey)) {
    requirePermission(permissions, "platform.dashboard.read", "platform.dashboard.configure");
    const admin = await read(dependencies.adminDashboard);
    if (!admin.canUpdate)
      throw new Error(
        "Seu perfil não pode configurar o Dashboard Admin. Nenhuma configuração foi alterada.",
      );
    const configuration = await read(dependencies.adminDefaults);
    const version = revision(admin.version);
    add(
      "dashboard:admin",
      "Dashboard Admin",
      "Substitui os componentes, visibilidade e posições personalizados pelo layout padrão da raiz.",
      () => dependencies.saveAdminDashboard(configuration, version),
    );
  }
  if (selected.chat) {
    if (!scope) {
      const snapshot = await read(dependencies.chatDashboard);
      add(
        "dashboard:chat",
        "Dashboard Chat",
        "Substitui componentes, visibilidade e posições pelo layout padrão do Chat.",
        async () => {
          guard();
          const current = await dependencies.chatDashboard();
          guard();
          if (!same(current, snapshot))
            throw new Error("O Dashboard Chat mudou desde a conferência. Reabra a restauração.");
          guard();
          const result = await dependencies.saveChatDashboard({
            version: 2,
            nativeRevision: DASHBOARD_NATIVE_REVISION,
            components: structuredClone(DEFAULT_DASHBOARD_COMPONENTS),
          });
          guard();
          return result;
        },
      );
    }
    const filters = await read(dependencies.chatFilters);
    const expected = revision(filters.revision);
    add(
      "filters:chat",
      "Apresentação do Chat e Impressão de Conversas",
      "Restaura os filtros padrão e desmarca os três dados corporativos dos cards, a impressão de logs e a impressão de dados corporativos.",
      () => dependencies.saveChatFilters(null, expected),
    );
  }
  if (!scope && selected.tickets) {
    const config = await read(dependencies.ticketDashboard);
    if (!config.canConfigure)
      throw new Error(
        "Seu perfil não pode configurar o Dashboard Chamados. Nenhuma configuração foi alterada.",
      );
    const expected = revision(config.revision),
      components = defaultTicketComponents();
    add(
      "dashboard:tickets",
      "Dashboard Chamados",
      "Substitui componentes, visibilidade e posições pelo layout padrão de Chamados.",
      () =>
        dependencies.saveTicketDashboard(
          ticketWidgetsFromComponents(components),
          expected,
          components,
        ),
    );
  }
  if (!scope && selected.subscriptions) {
    const config = await read(dependencies.subscriptionDashboard);
    if (!config.canConfigure)
      throw new Error(
        "Seu perfil não pode configurar o Dashboard Assinaturas. Nenhuma configuração foi alterada.",
      );
    const expected = revision(config.revision);
    add(
      "dashboard:subscriptions",
      "Dashboard Assinaturas",
      "Substitui componentes, visibilidade e posições pelo layout padrão de Assinaturas.",
      () => dependencies.saveSubscriptionDashboard(defaultSubscriptionComponents(), expected),
    );
  }
  if (!scope && selected.telemetry) {
    const config = await read(dependencies.telemetryDashboard);
    const expected = revision(config.revision);
    add(
      "dashboard:telemetry",
      "Dashboard Telemetria",
      "Remove o layout personalizado e restaura os componentes padrão de Telemetria.",
      () => dependencies.saveTelemetryDashboard(expected, null),
    );
  }
  if (selected.chat || selected.tickets) {
    const protocols = await read(dependencies.protocols);
    for (const module of [selected.chat ? "CHAT" : null, selected.tickets ? "TICKET" : null].filter(
      Boolean,
    ) as Array<"CHAT" | "TICKET">) {
      const token = protocols.find((item) => item.module === module)?.restoreDefaults;
      if (
        !token ||
        typeof token.expectedPeriodKey !== "string" ||
        !(
          typeof token.expectedSequenceState === "string" &&
          /^[a-f0-9]{64}$/.test(token.expectedSequenceState)
        ) ||
        !Number.isSafeInteger(token.nextSequence) ||
        token.nextSequence < 1
      )
        throw new Error("Não foi possível concluir a conferência das configurações.");
      add(
        `protocol:${module}`,
        `Formato de numeração ${module === "CHAT" ? "do Chat" : "de Chamados"}`,
        `Restaura somente o formato padrão, preservando os números emitidos e sem reduzir ou zerar o próximo sequencial (${token.nextSequence}).`,
        () =>
          dependencies.restoreProtocol({
            module,
            expectedPeriodKey: token.expectedPeriodKey,
            expectedSequenceState: token.expectedSequenceState,
          }),
      );
    }
  }
  const plan = Object.freeze({
    steps: Object.freeze(
      steps.map(({ id, label, consequence }) => Object.freeze({ id, label, consequence })),
    ),
    identity: Object.freeze({ id: user.id, tenantId: user.empresaId }),
  });
  plans.set(plan, {
    state: "ready",
    steps,
    guard,
    deps: dependencies,
    modules: { ...modules },
    user: { ...user },
    permissions: [...permissions],
  });
  return plan;
}
/** Sequential, explicitly confirmed execution. Failure consumes the plan and never retries. */
export async function applyGeneralSettingsRestore(
  plan: GeneralRestorePlan,
  confirmation: { confirmed: boolean; acknowledged: boolean },
): Promise<GeneralRestoreResult> {
  const state = plans.get(plan);
  if (!state || state.state !== "ready")
    throw new Error("Este plano não pode ser reutilizado. Faça uma nova conferência.");
  if (!confirmation.confirmed || !confirmation.acknowledged)
    throw new Error("Confirme a leitura das consequências antes de restaurar.");
  state.state = "running";
  const completed: string[] = [];
  let current: PrivateStep | undefined;
  let writeStarted = false;
  const guarded = async <T>(operation: () => Promise<T>) => {
    state.guard();
    const value = await operation();
    state.guard();
    return value;
  };
  try {
    const auth = await guarded(state.deps.authorization);
    assertAuthorization(auth, state.user);
    if (!same([...auth.permissions].sort(), [...state.permissions].sort()))
      throw new Error("As permissões mudaram desde a conferência. Reabra a restauração.");
    const entitlements = await guarded(state.deps.entitlements);
    if (
      entitlements.tenantId !== state.user.empresaId ||
      !sameModules(modulesFrom(entitlements.features), state.modules)
    )
      throw new Error("Os módulos da empresa mudaram desde a conferência.");
    for (const step of state.steps) {
      current = step;
      state.guard();
      writeStarted = true;
      await step.apply();
      state.guard();
      completed.push(step.id);
      current = undefined;
      writeStarted = false;
    }
    state.state = "complete";
    return { completed, pending: [] };
  } catch (error) {
    state.state = "failed";
    const uncertain = writeStarted ? current?.id : undefined;
    throw new GeneralRestoreFailure({
      completed,
      uncertain,
      pending: state.steps
        .map((step) => step.id)
        .filter((id) => !completed.includes(id) && id !== uncertain),
      message: error instanceof Error ? error.message : "Não foi possível concluir a restauração.",
    });
  }
}
const registrationLabels: Record<ApiRegistrationCaseKey, string> = {
  contacts: "Contatos",
  contactCompanies: "Clientes",
  contactDepartments: "Departamentos do contato",
  contactProfiles: "Perfis do contato",
  attendants: "Usuários/Atendentes",
  accessProfiles: "Perfis de acesso",
  departments: "Departamentos",
  tags: "Etiquetas",
  botFlows: "Fluxo de Bot",
  automations: "Automações",
  aiAgents: "Agentes de IA",
  ticketTitles: "Títulos dos chamados",
};

// Authoritative defaults: backend/src/tasks/tasks.service.ts TASK_DEFAULT_SETTINGS.
// Preserve the tenant's SMTP binding: it is not a factory preference we may disconnect.
const TASK_FACTORY_DEFAULTS: Omit<TaskSettings, "defaultSmtpAccountId"> = {
  popupEnabled: true,
  whatsappEnabled: false,
  emailEnabled: false,
  bellEnabled: true,
  defaultLeadMinutes: 0,
  timezone: "America/Sao_Paulo",
};
function taskSettingsSnapshot(value: TaskSettings): TaskSettings {
  if (
    !value ||
    [value.popupEnabled, value.whatsappEnabled, value.emailEnabled, value.bellEnabled].some(
      (flag) => typeof flag !== "boolean",
    ) ||
    !Number.isSafeInteger(value.defaultLeadMinutes) ||
    value.defaultLeadMinutes < 0 ||
    typeof value.timezone !== "string" ||
    !value.timezone ||
    !(
      value.defaultSmtpAccountId === null ||
      (typeof value.defaultSmtpAccountId === "string" && value.defaultSmtpAccountId.length > 0)
    )
  ) {
    throw new Error(
      "As preferências de tarefas estão indisponíveis. Nenhuma configuração foi alterada.",
    );
  }
  return {
    popupEnabled: value.popupEnabled,
    whatsappEnabled: value.whatsappEnabled,
    emailEnabled: value.emailEnabled,
    defaultSmtpAccountId: value.defaultSmtpAccountId,
    bellEnabled: value.bellEnabled,
    defaultLeadMinutes: value.defaultLeadMinutes,
    timezone: value.timezone,
  };
}
