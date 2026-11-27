import { CHAT_FILTER_DEFAULTS } from "./chat-filter-configuration";
// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import {
  preflightGeneralSettingsRestore,
  applyGeneralSettingsRestore,
  GeneralRestoreFailure,
  type GeneralRestoreDependencies,
  type RestoreModules,
} from "./general-settings-restore";
import { REGISTRATION_CASE_KEYS } from "./trixus-api";
const off: RestoreModules = { chat: false, tickets: false, telemetry: false, subscriptions: false };
const all: RestoreModules = { chat: true, tickets: true, telemetry: true, subscriptions: true };
const permissions = [
  "settings.manage",
  "chat.configure",
  "tickets.configure",
  "telemetry.settings.configure",
  "menu.configure",
  "schedules.read",
  "schedules.update",
  "dashboard.read",
  "dashboard.create",
  "dashboard.update",
  "dashboard.delete",
  "tickets.dashboard.read",
  "tickets.dashboard.configure",
  "subscriptions.dashboard.read",
  "subscriptions.dashboard.configure",
  "telemetry.dashboard.read",
  "telemetry.dashboard.configure",
];
const user = { id: "user-a", empresaId: "tenant-a", roleKey: "tenant_admin", permissions };
function setup(modules = all) {
  const writeOrder: string[] = [];
  const values = Object.fromEntries(REGISTRATION_CASE_KEYS.map((key) => [key, false])) as Record<
    import("./trixus-api").ApiRegistrationCaseKey,
    boolean
  >;
  values.contacts = true;
  const write = <K extends keyof GeneralRestoreDependencies>(id: string) =>
    vi.fn(
      (
        ..._args: Parameters<GeneralRestoreDependencies[K]>
      ): ReturnType<GeneralRestoreDependencies[K]> => {
        writeOrder.push(id);
        return Promise.resolve({}) as ReturnType<GeneralRestoreDependencies[K]>;
      },
    );
  const deps: GeneralRestoreDependencies = {
    guard: () => () => {},
    authorization: vi.fn(async () => ({
      user: { id: user.id },
      tenant: { id: user.empresaId },
      permissions: [...permissions],
    })),
    entitlements: vi.fn(async () => ({ tenantId: user.empresaId, features: { ...modules } })),
    masterCapabilities: vi.fn(async () => ({
      capabilities: { canAssignAdministratorProfile: true },
    })),
    companyTimezone: vi.fn(async () => ({ timezone: "America/Manaus" })),
    updateCompanyTimezone: write<"updateCompanyTimezone">("timezone"),
    taskCapabilities: vi.fn(async () => ({
      enabled: true,
      workerEnabled: false,
      smtpConfigured: true,
      channels: [],
      attachmentsEnabled: false,
    })),
    taskSettings: vi.fn(async () => ({
      popupEnabled: false,
      whatsappEnabled: true,
      emailEnabled: true,
      defaultSmtpAccountId: "smtp-existing",
      bellEnabled: false,
      defaultLeadMinutes: 30,
      timezone: "America/Manaus",
    })),
    updateTaskSettings: write<"updateTaskSettings">("tasks"),
    menu: vi.fn(async () => ({ revision: 4, configuration: null, canConfigure: true })),
    updateMenu: write<"updateMenu">("menu"),
    registrationCase: vi.fn(async () => ({
      values: { ...values },
      counts: Object.fromEntries(REGISTRATION_CASE_KEYS.map((key) => [key, 0])) as Record<
        import("./trixus-api").ApiRegistrationCaseKey,
        number
      >,
    })),
    updateRegistrationCase: write<"updateRegistrationCase">("case"),
    chatFilters: vi.fn(async () => ({
      revision: 9,
      configuration: CHAT_FILTER_DEFAULTS,
      defaults: CHAT_FILTER_DEFAULTS,
    })),
    saveChatFilters: write<"saveChatFilters">("filters"),
    protocols: vi.fn(
      async () =>
        ["CHAT", "TICKET"].map((module) => ({
          module,
          restoreDefaults: {
            expectedPeriodKey: "2026",
            expectedSequenceState: "a".repeat(64),
            nextSequence: 17,
          },
        })) as Awaited<ReturnType<GeneralRestoreDependencies["protocols"]>>,
    ),
    restoreProtocol: write<"restoreProtocol">("protocol"),
    chatDashboard: vi.fn(async () => ({
      configuration: { version: 2, components: [] },
      updatedAt: null,
    })),
    saveChatDashboard: write<"saveChatDashboard">("chat"),
    ticketDashboard: vi.fn(async () => ({ revision: 5, widgets: {}, canConfigure: true })),
    saveTicketDashboard: write<"saveTicketDashboard">("tickets"),
    subscriptionDashboard: vi.fn(async () => ({
      revision: 7,
      components: null,
      canConfigure: true,
    })),
    saveSubscriptionDashboard: write<"saveSubscriptionDashboard">("subscriptions"),
    telemetryDashboard: vi.fn(async () => ({ revision: 11, components: null })),
    saveTelemetryDashboard: write<"saveTelemetryDashboard">("telemetry"),
    adminDashboard: vi.fn(async () => ({
      version: 6,
      configuration: { schemaVersion: 1 as const, components: [] },
      updatedAt: null,
      canUpdate: true,
    })),
    saveAdminDashboard: write<"saveAdminDashboard">("admin"),
    adminDefaults: vi.fn(async () => ({ schemaVersion: 1 as const, components: [] })),
  };
  const writes = () =>
    Object.entries(deps)
      .filter(([key]) => /^(update|save|restoreProtocol)/.test(key))
      .reduce((n, [, fn]) => n + (fn as ReturnType<typeof vi.fn>).mock.calls.length, 0);
  return { deps, values, writeOrder, writes };
}
describe("general settings restore", () => {
  it("preflights every active configuration without writing; confirmation preserves protocol state", async () => {
    const { deps, writes } = setup();
    const plan = await preflightGeneralSettingsRestore(user, all, deps);
    expect(writes()).toBe(0);
    expect(deps.protocols).toHaveBeenCalledOnce();
    expect(deps.ticketDashboard).toHaveBeenCalledOnce();
    expect(deps.telemetryDashboard).toHaveBeenCalledOnce();
    expect(plan.steps.map((step) => step.id)).toEqual([
      "company:timezone",
      "tasks:settings",
      "menu",
      "case:contacts",
      "dashboard:chat",
      "filters:chat",
      "dashboard:tickets",
      "dashboard:subscriptions",
      "dashboard:telemetry",
      "protocol:CHAT",
      "protocol:TICKET",
    ]);
    await expect(
      applyGeneralSettingsRestore(plan, { confirmed: false, acknowledged: true }),
    ).rejects.toThrow("Confirme");
    expect(writes()).toBe(0);
    const result = await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
    expect(result.pending).toEqual([]);
    expect(result.completed).toHaveLength(11);
    expect(deps.updateMenu).toHaveBeenCalledWith(null, 4);
    expect(deps.saveChatFilters).toHaveBeenCalledWith(null, 9);
    expect(deps.updateRegistrationCase).toHaveBeenCalledWith({ key: "contacts", enabled: false });
    expect(deps.restoreProtocol).toHaveBeenNthCalledWith(1, {
      module: "CHAT",
      expectedPeriodKey: "2026",
      expectedSequenceState: "a".repeat(64),
    });
    expect(deps.restoreProtocol).toHaveBeenNthCalledWith(2, {
      module: "TICKET",
      expectedPeriodKey: "2026",
      expectedSequenceState: "a".repeat(64),
    });
    expect(deps.saveTelemetryDashboard).toHaveBeenCalledWith(11, null);
    expect(deps.saveChatDashboard).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 2,
        nativeRevision: expect.any(Number),
        components: expect.any(Array),
      }),
    );
    await expect(
      applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true }),
    ).rejects.toThrow("reutilizado");
  });
  it("omits disabled modules, their numbering and text policies", async () => {
    const { deps, values } = setup(off);
    values.tags = true;
    values.ticketTitles = true;
    const plan = await preflightGeneralSettingsRestore(user, off, deps);
    expect(plan.steps.map((step) => step.id)).toEqual([
      "company:timezone",
      "menu",
      "case:contacts",
    ]);
    expect(deps.protocols).not.toHaveBeenCalled();
    expect(deps.chatDashboard).not.toHaveBeenCalled();
    expect(deps.ticketDashboard).not.toHaveBeenCalled();
    expect(deps.adminDashboard).not.toHaveBeenCalled();
    await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
    expect(deps.updateRegistrationCase).toHaveBeenCalledTimes(1);
  });
  it("rejects missing permissions and unsafe numbering before the first write", async () => {
    const missing = setup();
    vi.mocked(missing.deps.authorization).mockResolvedValue({
      user: { id: user.id },
      tenant: { id: user.empresaId },
      permissions: ["settings.manage"],
    });
    await expect(preflightGeneralSettingsRestore(user, all, missing.deps)).rejects.toThrow(
      "permissões",
    );
    expect(missing.writes()).toBe(0);
    const unsafe = setup();
    vi.mocked(unsafe.deps.protocols).mockResolvedValue([{ module: "CHAT" }]);
    await expect(preflightGeneralSettingsRestore(user, all, unsafe.deps)).rejects.toThrow(
      "Não foi possível concluir a conferência das configurações.",
    );
    expect(unsafe.writes()).toBe(0);
  });
  it("validates server canConfigure and revisions before returning a plan", async () => {
    const { deps, writes } = setup();
    vi.mocked(deps.ticketDashboard).mockResolvedValue({
      revision: 3,
      widgets: {},
      canConfigure: false,
    });
    await expect(preflightGeneralSettingsRestore(user, all, deps)).rejects.toThrow(
      "Dashboard Chamados",
    );
    expect(writes()).toBe(0);
    const invalid = setup(off);
    vi.mocked(invalid.deps.menu).mockResolvedValue({
      revision: -1,
      configuration: null,
      canConfigure: true,
    });
    await expect(preflightGeneralSettingsRestore(user, off, invalid.deps)).rejects.toThrow(
      "Revisão",
    );
    expect(invalid.writes()).toBe(0);
  });
  it("checks authorization and modules again before any write", async () => {
    const { deps, writes } = setup(off);
    const plan = await preflightGeneralSettingsRestore(user, off, deps);
    vi.mocked(deps.authorization).mockResolvedValue({
      user: { id: user.id },
      tenant: { id: user.empresaId },
      permissions: [],
    });
    await expect(
      applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true }),
    ).rejects.toMatchObject({ result: { completed: [], pending: plan.steps.map((x) => x.id) } });
    expect(writes()).toBe(0);
  });
  it("stops sequential execution on failure and reports completed, uncertain and pending steps", async () => {
    const { deps } = setup();
    vi.mocked(deps.updateRegistrationCase).mockRejectedValue(new Error("Falha de gravação"));
    const plan = await preflightGeneralSettingsRestore(user, all, deps);
    try {
      await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
      throw new Error("Expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(GeneralRestoreFailure);
      expect((error as GeneralRestoreFailure).result).toMatchObject({
        completed: ["company:timezone", "tasks:settings", "menu"],
        uncertain: "case:contacts",
      });
    }
    expect(deps.saveChatDashboard).not.toHaveBeenCalled();
    expect(deps.restoreProtocol).not.toHaveBeenCalled();
    await expect(
      applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true }),
    ).rejects.toThrow("reutilizado");
  });
  it("does not proceed after a context change following a possibly committed write", async () => {
    const { deps } = setup();
    let active = true;
    deps.guard = () => () => {
      if (!active) throw new Error("Contexto alterado");
    };
    vi.mocked(deps.updateMenu).mockImplementation(async () => {
      active = false;
      return {} as Awaited<ReturnType<GeneralRestoreDependencies["updateMenu"]>>;
    });
    const plan = await preflightGeneralSettingsRestore(user, all, deps);
    await expect(
      applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true }),
    ).rejects.toMatchObject({
      result: { completed: ["company:timezone", "tasks:settings"], uncertain: "menu" },
    });
    expect(deps.updateRegistrationCase).not.toHaveBeenCalled();
  });
  it("rejects a stale unversioned dashboard before changing it", async () => {
    const { deps } = setup({ ...off, chat: true });
    const plan = await preflightGeneralSettingsRestore(user, { ...off, chat: true }, deps);
    vi.mocked(deps.chatDashboard).mockResolvedValue({
      configuration: { other: true },
      updatedAt: "changed",
    });
    await expect(
      applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true }),
    ).rejects.toThrow("Dashboard Chat mudou");
    expect(deps.saveChatDashboard).not.toHaveBeenCalled();
    expect(deps.saveChatFilters).not.toHaveBeenCalled();
  });
  it("includes Admin only with root grant and server update approval", async () => {
    const { deps } = setup(off);
    const rootPermissions = [
      ...permissions,
      "central.access",
      "platform.dashboard.read",
      "platform.dashboard.configure",
    ];
    vi.mocked(deps.authorization).mockResolvedValue({
      user: { id: user.id },
      tenant: { id: user.empresaId },
      permissions: rootPermissions,
    });
    const plan = await preflightGeneralSettingsRestore(user, off, deps);
    expect(plan.steps.some((step) => step.id === "dashboard:admin")).toBe(true);
    await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
    expect(deps.saveAdminDashboard).toHaveBeenCalledWith(
      { schemaVersion: 1 as const, components: [] },
      6,
    );
  });
});
it("rejects incomplete Chat restore grants and malformed protocol tokens without writes", async () => {
  const rights = setup({ ...off, chat: true });
  vi.mocked(rights.deps.authorization).mockResolvedValue({
    user: { id: user.id },
    tenant: { id: user.empresaId },
    permissions: permissions.filter((permission) => permission !== "dashboard.delete"),
  });
  await expect(
    preflightGeneralSettingsRestore(user, { ...off, chat: true }, rights.deps),
  ).rejects.toThrow("dashboard.delete");
  expect(rights.writes()).toBe(0);
  const malformed = setup({ ...off, chat: true });
  vi.mocked(malformed.deps.protocols).mockResolvedValue([
    {
      module: "CHAT",
      restoreDefaults: {
        expectedPeriodKey: "2026",
        expectedSequenceState: "not-a-state-token",
        nextSequence: 17,
      },
    },
  ]);
  await expect(
    preflightGeneralSettingsRestore(user, { ...off, chat: true }, malformed.deps),
  ).rejects.toThrow("Não foi possível concluir a conferência das configurações.");
  expect(malformed.writes()).toBe(0);
});

it("restores tenant defaults while preserving the SMTP binding, with all reads before writes", async () => {
  const { deps, writes } = setup();
  const plan = await preflightGeneralSettingsRestore(user, all, deps);
  expect(writes()).toBe(0);
  expect(deps.companyTimezone).toHaveBeenCalledOnce();
  expect(deps.taskSettings).toHaveBeenCalledOnce();
  await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
  expect(deps.updateCompanyTimezone).toHaveBeenCalledWith({ timezone: "America/Sao_Paulo" });
  expect(deps.updateTaskSettings).toHaveBeenCalledWith({
    popupEnabled: true,
    whatsappEnabled: false,
    emailEnabled: false,
    defaultSmtpAccountId: "smtp-existing",
    bellEnabled: true,
    defaultLeadMinutes: 0,
    timezone: "America/Sao_Paulo",
  });
  expect(deps.companyTimezone).toHaveBeenCalledTimes(2);
  expect(deps.taskSettings).toHaveBeenCalledTimes(2);
});
it("does not restore unavailable task runtime or request its protected settings", async () => {
  const { deps } = setup();
  vi.mocked(deps.taskCapabilities).mockResolvedValue({ enabled: false } as Awaited<
    ReturnType<GeneralRestoreDependencies["taskCapabilities"]>
  >);
  const plan = await preflightGeneralSettingsRestore(user, all, deps);
  expect(plan.steps.some((step) => step.id === "tasks:settings")).toBe(false);
  expect(deps.taskSettings).not.toHaveBeenCalled();
});
it("rejects missing Chat configuration permission or unavailable settings during preflight without writes", async () => {
  const missing = setup();
  vi.mocked(missing.deps.authorization).mockResolvedValue({
    user: { id: user.id },
    tenant: { id: user.empresaId },
    permissions: permissions.filter((p) => p !== "chat.configure"),
  });
  await expect(preflightGeneralSettingsRestore(user, all, missing.deps)).rejects.toThrow(
    "chat.configure",
  );
  expect(missing.writes()).toBe(0);
  const invalid = setup();
  vi.mocked(invalid.deps.taskSettings).mockResolvedValue(
    {} as Awaited<ReturnType<GeneralRestoreDependencies["taskSettings"]>>,
  );
  await expect(preflightGeneralSettingsRestore(user, all, invalid.deps)).rejects.toThrow(
    "preferências de tarefas estão indisponíveis",
  );
  expect(invalid.writes()).toBe(0);
  const unavailable = setup();
  vi.mocked(unavailable.deps.companyTimezone).mockRejectedValue(
    new Error("Impersonação não permitida"),
  );
  await expect(preflightGeneralSettingsRestore(user, all, unavailable.deps)).rejects.toThrow(
    "Impersonação",
  );
  expect(unavailable.writes()).toBe(0);
});
it("rejects changed timezone or task snapshot instead of overwriting concurrent changes", async () => {
  const stale = setup();
  const plan = await preflightGeneralSettingsRestore(user, all, stale.deps);
  vi.mocked(stale.deps.companyTimezone).mockResolvedValue({ timezone: "UTC" });
  await expect(
    applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true }),
  ).rejects.toThrow("fuso horário mudou");
  expect(stale.writes()).toBe(0);
  const changed = setup();
  const other = await preflightGeneralSettingsRestore(user, all, changed.deps);
  vi.mocked(changed.deps.taskSettings).mockResolvedValue({
    ...(await changed.deps.taskSettings()),
    defaultSmtpAccountId: "another-account",
  });
  await expect(
    applyGeneralSettingsRestore(other, { confirmed: true, acknowledged: true }),
  ).rejects.toThrow("preferências de tarefas mudaram");
  expect(changed.deps.updateTaskSettings).not.toHaveBeenCalled();
  expect(changed.deps.updateMenu).not.toHaveBeenCalled();
});

it("scopes Chat restore without reading or writing General or other modules", async () => {
  const { deps, writeOrder } = setup();
  const plan = await preflightGeneralSettingsRestore(user, all, deps, "chat");
  expect(plan.steps.map((step) => step.id)).toEqual([
    "tasks:settings",
    "filters:chat",
    "protocol:CHAT",
  ]);
  expect(deps.companyTimezone).not.toHaveBeenCalled();
  expect(deps.menu).not.toHaveBeenCalled();
  expect(deps.registrationCase).not.toHaveBeenCalled();
  expect(deps.adminDashboard).not.toHaveBeenCalled();
  expect(deps.ticketDashboard).not.toHaveBeenCalled();
  expect(deps.subscriptionDashboard).not.toHaveBeenCalled();
  expect(deps.telemetryDashboard).not.toHaveBeenCalled();
  await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
  expect(writeOrder).toEqual(["tasks", "filters", "protocol"]);
  expect(deps.chatDashboard).not.toHaveBeenCalled();
  expect(deps.saveChatDashboard).not.toHaveBeenCalled();
});
it("scopes General restore without reading module settings", async () => {
  const { deps, writeOrder } = setup();
  const plan = await preflightGeneralSettingsRestore(user, all, deps, "general");
  expect(plan.steps.map((step) => step.id)).toEqual(["company:timezone", "menu", "case:contacts"]);
  expect(deps.taskCapabilities).not.toHaveBeenCalled();
  expect(deps.protocols).not.toHaveBeenCalled();
  expect(deps.chatFilters).not.toHaveBeenCalled();
  expect(deps.chatDashboard).not.toHaveBeenCalled();
  await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
  expect(writeOrder).toEqual(["timezone", "menu", "case"]);
});
it.each(["tickets", "subscriptions", "telemetry"] as const)(
  "limits %s restore to its own steps",
  async (scope) => {
    const { deps, writeOrder } = setup();
    vi.mocked(deps.authorization).mockResolvedValue({
      user: { id: user.id },
      tenant: { id: user.empresaId },
      permissions: [...permissions, "platform.settings.update"],
    });
    const plan = await preflightGeneralSettingsRestore(user, all, deps, scope);
    expect(plan.steps.map((step) => step.id)).toEqual(
      scope === "tickets" ? ["protocol:TICKET"] : [],
    );
    await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
    expect(writeOrder).toEqual(scope === "tickets" ? ["protocol"] : []);
    expect(deps.updateCompanyTimezone).not.toHaveBeenCalled();
    expect(deps.updateMenu).not.toHaveBeenCalled();
    expect(deps.ticketDashboard).not.toHaveBeenCalled();
    expect(deps.subscriptionDashboard).not.toHaveBeenCalled();
    expect(deps.telemetryDashboard).not.toHaveBeenCalled();
  },
);
it("rejects a disabled module without preparing any writes", async () => {
  const { deps, writes } = setup(off);
  await expect(preflightGeneralSettingsRestore(user, off, deps, "chat")).rejects.toThrow(
    "não está habilitado",
  );
  expect(writes()).toBe(0);
});
it("restores Chat parameters with its section grant alone and never touches dashboards", async () => {
  const { deps, writeOrder } = setup();
  const actor = { ...user, roleKey: "operator", permissions: ["chat.configure"] };
  vi.mocked(deps.authorization).mockResolvedValue({
    user: { id: actor.id },
    tenant: { id: actor.empresaId },
    permissions: actor.permissions,
  });
  const plan = await preflightGeneralSettingsRestore(actor, all, deps, "chat");
  expect(plan.steps.every((step) => !step.id.startsWith("dashboard:"))).toBe(true);
  await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
  expect(writeOrder).toEqual(["tasks", "filters", "protocol"]);
  expect(deps.chatDashboard).not.toHaveBeenCalled();
  expect(deps.saveChatDashboard).not.toHaveBeenCalled();
});
it("does not use General access as authorization for another module restore", async () => {
  const { deps, writes } = setup();
  const actor = { ...user, roleKey: "operator", permissions: ["settings.manage"] };
  vi.mocked(deps.authorization).mockResolvedValue({
    user: { id: actor.id },
    tenant: { id: actor.empresaId },
    permissions: actor.permissions,
  });
  await expect(preflightGeneralSettingsRestore(actor, all, deps, "chat")).rejects.toThrow(
    "chat.configure",
  );
  expect(writes()).toBe(0);
});

it("omits company editing for a non-master while restoring General parameters", async () => {
  const { deps, writeOrder } = setup(off);
  vi.mocked(deps.masterCapabilities).mockResolvedValue({
    capabilities: { canAssignAdministratorProfile: false },
  });
  const plan = await preflightGeneralSettingsRestore(user, off, deps, "general");
  expect(plan.steps.some((step) => step.id === "company:timezone")).toBe(false);
  await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged: true });
  expect(deps.updateCompanyTimezone).not.toHaveBeenCalled();
  expect(deps.updateMenu).toHaveBeenCalled();
});
