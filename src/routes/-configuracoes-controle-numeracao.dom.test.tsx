// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiProtocolSettings } from "@/lib/trixus-api";

const api = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  search: {} as { module?: "CHAT" | "TICKET" },
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: object) => ({ ...options, useSearch: () => api.search }),
}));
vi.mock("@/lib/trixus-api", () => ({
  organizationApi: { protocolSettings: api.load, updateProtocolSettings: api.save },
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data: { features: { chat: true, tickets: true } },
    isError: false,
  }),
  tenantModules: () => ({ chat: true, tickets: true }),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) =>
    select({ user: { id: "u", empresaId: "t" } }),
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/components/modal", () => ({ ConfirmDialog: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { Route } from "./configuracoes.controle-numeracao";

let host: HTMLDivElement;
let root: Root;
const initial = (
  module: ApiProtocolSettings["module"],
  preview = "2026.000030",
): ApiProtocolSettings => ({
  module,
  format: "YEAR_SEQUENCE",
  digits: 3,
  reset: "YEARLY",
  customPattern: null,
  preview,
  nextSequence: 30,
  sequencePeriodKey: "2026",
  sequenceState: "opaque-state",
});
const field = (section: Element, text: string) => {
  const label = [...section.querySelectorAll("label")].find((el) =>
    el.firstElementChild?.textContent?.includes(text),
  );
  if (!label) throw new Error(`Missing field ${text}`);
  return label;
};
async function change(element: HTMLSelectElement | HTMLInputElement, value: string) {
  await act(async () => {
    const prototype =
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function mount(items = [initial("CHAT"), initial("TICKET", "2026.001000")]) {
  api.load.mockResolvedValue(items);
  api.save.mockImplementation(async (payload) => ({ ...payload, preview: "2026.030" }));
  const Component = (Route as unknown as { component: React.ComponentType }).component;
  await (Component as React.ComponentType & { preload?: () => Promise<unknown> }).preload?.();
  await act(async () => root.render(<Component />));
  return [...host.querySelectorAll("section")];
}
beforeEach(() => {
  vi.resetAllMocks();
  api.search = {};
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-28T12:00:00Z"));
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("NETWORK_BLOCKED");
    }),
  );
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Controle de numeração · interação isolada", () => {
  it("mostra e salva somente o módulo escolhido no agrupador", async () => {
    api.search = { module: "TICKET" };
    const sections = await mount();
    expect(sections).toHaveLength(1);
    await act(async () =>
      sections[0].querySelector<HTMLInputElement>('input[value="CUSTOM"]')!.click(),
    );
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent?.includes("Salvar alterações"))!
        .click(),
    );
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.save.mock.calls[0][0].module).toBe("TICKET");
  });

  it("mantém Personalizado por último nos dois módulos e preserva sequenciais 30 e 1000 com três dígitos mínimos", async () => {
    const sections = await mount();
    expect(sections).toHaveLength(2);
    for (const section of sections) {
      expect(
        [...section.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map(
          (input) => input.value,
        ),
      ).toEqual(["YEAR_SEQUENCE", "YEAR_MONTH_SEQUENCE", "DATE_SEQUENCE", "SEQUENCE", "CUSTOM"]);
    }
    expect(
      field(sections[0], "Visualização do próximo protocolo").querySelector("input")!.value,
    ).toBe("2026.030");
    expect(
      field(sections[1], "Visualização do próximo protocolo").querySelector("input")!.value,
    ).toBe("2026.1000");
  });

  it("seleciona reset diário bloqueado para Data, normaliza Personalizado e salva o estado exibido", async () => {
    const [chat] = await mount();
    await act(async () =>
      chat.querySelector<HTMLInputElement>('input[value="DATE_SEQUENCE"]')!.click(),
    );
    let reset = field(chat, "Resetar sequencial").querySelector("select")!;
    expect(reset.value).toBe("DAILY");
    expect(reset.disabled).toBe(true);
    expect(field(chat, "Visualização do próximo protocolo").querySelector("input")!.value).toBe(
      "20261028.030",
    );
    await act(async () => chat.querySelector<HTMLInputElement>('input[value="CUSTOM"]')!.click());
    reset = field(chat, "Resetar sequencial").querySelector("select")!;
    expect(reset.value).toBe("NEVER");
    expect(reset.disabled).toBe(false);
    const custom = field(chat, "Padrão personalizado");
    expect(
      field(chat, "Resetar sequencial").compareDocumentPosition(custom) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      custom.compareDocumentPosition(field(chat, "Visualização do próximo protocolo")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await change(reset, "MONTHLY");
    const displayedPreview = field(chat, "Visualização do próximo protocolo").querySelector(
      "input",
    )!.value;
    expect(displayedPreview).toBe("CHAT.2026.030");
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent?.includes("Salvar alterações"))!
        .click(),
    );
    expect(api.save).toHaveBeenCalledExactlyOnceWith({
      module: "CHAT",
      format: "CUSTOM",
      digits: 3,
      yearDigits: 4,
      reset: "MONTHLY",
      customPattern: null,
      confirmChange: false,
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

it("previews and persists the two-digit year without changing already-issued protocols", async () => {
  const sections = await mount([
    { ...initial("CHAT", "2026.000030"), format: "YEAR_SEQUENCE", digits: 4 },
    { ...initial("TICKET", "2026.001000"), format: "YEAR_SEQUENCE", digits: 4 },
  ]);
  const selector = sections[0].querySelector<HTMLSelectElement>(
    'select[aria-label="Dígitos do ano CHAT"]',
  )!;
  expect(selector.value).toBe("4");
  await change(selector, "2");
  expect(sections[0].textContent).toContain("26.0030");
  const save = [...host.querySelectorAll<HTMLButtonElement>("button")].find((x) =>
    x.textContent?.includes("Salvar alterações"),
  )!;
  await act(async () => save.click());
  expect(api.save.mock.calls.at(-1)?.[0]).toMatchObject({ module: "CHAT", yearDigits: 2 });
});

it("requires a strictly greater integer and explicit confirmation before advancing", async () => {
  await mount([initial("TICKET")]);
  await act(() =>
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Avançar sequência")!
      .click(),
  );
  const input = host.querySelector<HTMLInputElement>(
    '[aria-label="Próximo número sequencial TICKET"]',
  )!;
  async function inputValue(value: string) {
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await inputValue("30");
  expect(
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Confirmar avanço")!
      .disabled,
  ).toBe(true);
  await inputValue("50");
  const confirm = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(confirm.disabled).toBe(false);
  expect(api.save).not.toHaveBeenCalled();
  await act(() => confirm.click());
  await act(async () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Confirmar avanço")!.click(),
  );
  expect(api.save).toHaveBeenCalledWith(
    expect.objectContaining({
      module: "TICKET",
      nextSequence: 50,
      confirmSequenceAdvance: true,
      expectedPeriodKey: "2026",
      expectedSequenceState: "opaque-state",
    }),
  );
});
it("blocks advancing while the format has unsaved changes", async () => {
  const sections = await mount([initial("TICKET")]);
  await act(() => sections[0].querySelector<HTMLInputElement>('input[value="CUSTOM"]')!.click());
  expect(
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Avançar sequência")!
      .disabled,
  ).toBe(true);
  expect(host.textContent).toContain("Salve as configurações antes");
});
it("keeps the error visible after a stale-state rejection and does not report success", async () => {
  await mount([initial("TICKET")]);
  api.save.mockRejectedValueOnce(new Error("Estado desatualizado. Atualize os dados."));
  await act(() =>
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Avançar sequência")!
      .click(),
  );
  const input = host.querySelector<HTMLInputElement>(
    '[aria-label="Próximo número sequencial TICKET"]',
  )!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "60");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await act(async () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Confirmar avanço")!.click(),
  );
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Estado desatualizado");
  expect(host.textContent).toContain("Atualizar dados");
});

it("explains why advancement is unavailable for an ambiguous custom format", async () => {
  await mount([
    {
      ...initial("TICKET"),
      format: "CUSTOM",
      customPattern: "{YEAR}{SEQ}",
      nextSequence: undefined,
      sequenceState: undefined,
      sequenceAdvanceUnavailableReason: "Formato ambíguo: separe o ano e o sequencial.",
    },
  ]);
  expect(
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Avançar sequência")!
      .disabled,
  ).toBe(true);
  expect(host.textContent).toContain("Formato ambíguo: separe o ano e o sequencial.");
  expect(host.textContent).not.toContain("Atualize os dados para consultar o estado");
  expect(host.textContent).toContain("Visualização do próximo protocolo");
});

it("only shows year digits when the chosen numbering format uses a year, preserving the choice", async () => {
  const [section] = await mount([initial("CHAT")]);
  const selector = () =>
    section.querySelector<HTMLSelectElement>('[aria-label="Dígitos do ano CHAT"]');
  expect(selector()).not.toBeNull();
  await change(selector()!, "2");
  await act(async () =>
    section.querySelector<HTMLInputElement>('input[value="SEQUENCE"]')!.click(),
  );
  expect(selector()).toBeNull();
  await act(async () =>
    section.querySelector<HTMLInputElement>('input[value="YEAR_SEQUENCE"]')!.click(),
  );
  expect(selector()?.value).toBe("2");
});

it.each(["CHAT", "TICKET"] as const)(
  "restores %s immediately without resetting its sequence or requiring Save",
  async (module) => {
    api.search = { module };
    const stored = {
      ...initial(module),
      format: "CUSTOM" as const,
      customPattern: "X.{SEQ}",
      digits: 6,
      yearDigits: 2 as const,
      reset: "NEVER" as const,
      nextSequence: 456,
    };
    await mount([stored]);
    api.save.mockImplementation(async (payload) => {
      const saved = { ...stored, ...payload };
      api.load.mockResolvedValue([saved]);
      return saved;
    });
    const restore = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Restaurar padrão",
    )!;
    await act(async () => restore.click());
    expect(
      host.querySelector<HTMLInputElement>(
        `input[value="${module === "CHAT" ? "YEAR_SEQUENCE" : "SEQUENCE"}"]`,
      )?.checked,
    ).toBe(true);
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.save.mock.calls[0][0]).toMatchObject({
      module,
      format: module === "CHAT" ? "YEAR_SEQUENCE" : "SEQUENCE",
      digits: 3,
      yearDigits: 4,
      reset: module === "CHAT" ? "YEARLY" : "NEVER",
      customPattern: null,
    });
    expect(api.save.mock.calls[0][0]).not.toHaveProperty("nextSequence");
    const save = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.includes("Salvar alterações"),
    )!;
    expect(save.disabled).toBe(true);
  },
);

it("omits the entire sequence advancement section for Chat without changing its saved counter", async () => {
  api.search = { module: "CHAT" };
  await mount([initial("CHAT")]);
  expect(host.textContent).not.toContain("Próximo sequencial:");
  expect(host.textContent).not.toContain("Avançar sequência");
  expect(host.querySelector('[aria-label="Próximo número sequencial CHAT"]')).toBeNull();
  expect(host.textContent).toContain("Visualização do próximo protocolo");
  expect(api.save).not.toHaveBeenCalled();
});

it.each([
  ["CHAT", "Protocolo do Chat", "Chat"],
  ["TICKET", "Protocolo de Chamados", "Chamados"],
] as const)("shows a single module heading for %s", async (module, title, name) => {
  api.search = { module };
  await mount([initial(module)]);
  expect(host.querySelector("h2")?.textContent).toBe(title);
  expect(host.querySelector("h3")).toBeNull();
  expect(host.textContent).toContain("Defina o padrão dos protocolos do módulo " + name);
  expect(host.textContent).not.toContain("Defina os padrões dos protocolos de Chat e Chamados.");
});

// Session-hook mock accepts only the public identity fields exercised by this fixture.
type TestSessionSelector = (snapshot: {
  user: {
    id?: string;
    empresaId?: string;
    roleKey?: string;
    permissions?: string[];
    [key: string]: unknown;
  } | null;
  hydrated?: boolean;
}) => unknown;
