import { expect, it } from "vitest";
import {
  LEGACY_SETTINGS_CONTEXTS,
  settingsDestination,
  settingsTabLabel,
} from "./settings-route-context";
import { canAccessTenantRoute } from "./session";
import { isIndependentRegistrationRoute } from "./registration-catalog";
it("keeps every legacy tab on its section pathname with a readable breadcrumb", () => {
  for (const [legacy, context] of Object.entries(LEGACY_SETTINGS_CONTEXTS)) {
    const target = settingsDestination(context.section, context.tab);
    expect(target.to).not.toBe(legacy);
    expect(settingsTabLabel(target.to, target.search.tab)).toBeTruthy();
  }
  expect(settingsDestination("chat", "queues")).toEqual({
    to: "/configuracoes/chat",
    search: { tab: "chat-filters" },
  });
});
it("requires the shared configuration grant without granting general configuration or another module", () => {
  const grants = ["central.access", "platform.audit.read"];
  expect(canAccessTenantRoute("/configuracoes/assinaturas", grants, { subscriptions: true })).toBe(
    false,
  );
  expect(canAccessTenantRoute("/configuracoes/geral", grants, { subscriptions: true })).toBe(false);
  expect(canAccessTenantRoute("/configuracoes/chat", ["chat.configure"], { chat: false })).toBe(
    false,
  );
  expect(canAccessTenantRoute("/configuracoes/chat", ["settings.manage"], { chat: true })).toBe(
    false,
  );
});
it("keeps General and non-Chat sections independent of Chat onboarding", () => {
  for (const path of [
    "/configuracoes/geral",
    "/configuracoes/chamados",
    "/configuracoes/telemetria",
    "/configuracoes/assinaturas",
  ])
    expect(isIndependentRegistrationRoute(path)).toBe(true);
  expect(isIndependentRegistrationRoute("/configuracoes/chat")).toBe(false);
});

it("names the visible default tab when a section opens without tab search", () => {
  expect(settingsTabLabel("/configuracoes/geral", undefined)).toBe("Padrão de Cadastros");
  expect(settingsTabLabel("/configuracoes/chat", undefined)).toBe("Parâmetros Gerais");
  expect(settingsTabLabel("/configuracoes/chamados", undefined)).toBe("Numeração de Chamados");
  expect(settingsTabLabel("/configuracoes/telemetria", undefined)).toBe("Eventos");
  expect(settingsTabLabel("/configuracoes/assinaturas", undefined)).toBe(
    "Configuração da Plataforma",
  );
});
