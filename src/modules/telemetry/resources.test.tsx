// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const api = vi.hoisted(() => ({
  save: vi.fn(),
  saveGetrakCredentials: vi.fn(),
  removeGetrakCredentials: vi.fn(),
  testGetrakConnection: vi.fn(),
  startGetrakReceiving: vi.fn(),
  stopGetrakReceiving: vi.fn(),
  saveSsxCredentials: vi.fn(),
  removeSsxCredentials: vi.fn(),
  testSsxConnection: vi.fn(),
  startSsxReceiving: vi.fn(),
  stopSsxReceiving: vi.fn(),
}));
vi.mock("./api", () => ({ telemetryManagementApi: api }));
vi.mock("./lookup", () => ({
  TelemetryLookup: ({
    label,
  }: import("react").ComponentProps<
    typeof import("@/modules/telemetry/lookup").TelemetryLookup
  >) => (
    <label>
      {label}
      <input aria-label={label} />
    </label>
  ),
}));
vi.mock("./vehicle-avatar", () => ({
  VehicleAvatar: () => <span role="img" aria-label="Foto do veículo" />,
}));
import { ResourceForm } from "./resources";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  api.save.mockResolvedValue({ id: "connection-a", revision: 1 });
});
afterEach(() => {
  React.act(() => root.unmount());
  document.body.innerHTML = "";
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (x) => x.textContent?.trim() === text,
  )!;
const click = async (text: string) => React.act(async () => button(text).click());
async function setup(
  record: import("react").ComponentProps<typeof ResourceForm>["record"] = null,
  readOnly = false,
) {
  const saved = vi.fn();
  await React.act(() =>
    root.render(
      <ResourceForm
        kind="integrations"
        record={record}
        readOnly={readOnly}
        onClose={() => {}}
        onSaved={saved}
      />,
    ),
  );
  return saved;
}
async function changeName(name: string) {
  const input = document.querySelector<HTMLInputElement>("input[required]")!;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it("shows the Getrak credential fields and keeps physical connection testing explicit", async () => {
  await setup();
  expect(document.querySelector("[role=tablist]")).toBeNull();
  expect(button("Testar conexão").disabled).toBe(true);
  expect(document.querySelectorAll('input[type="password"]')).toHaveLength(2);
  expect(
    [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].every(
      (x) => !x.disabled,
    ),
  ).toBe(true);
  expect(document.body.textContent).toContain(
    "As chaves podem ser cadastradas quando você iniciar os testes físicos",
  );
  expect(document.body.textContent).not.toContain("ainda não estão implementadas");
  expect(api.save).not.toHaveBeenCalled();
});
it("saves only the connection draft, without tokens or invented connected state", async () => {
  const saved = await setup();
  await changeName("Getrak configurada");
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.save).toHaveBeenCalledWith(
    "integrations",
    null,
    0,
    expect.objectContaining({ name: "Getrak configurada", provider: "getrak", mode: "api" }),
  );
  const payload = api.save.mock.calls[0][3];
  expect(payload).not.toHaveProperty("apiKey");
  expect(payload).not.toHaveProperty("token");
  expect(payload).not.toHaveProperty("connectionStatus");
  expect(saved).toHaveBeenCalledOnce();
});
it("persists explicit Getrak client/vehicle filters and timezone without saving credentials as metadata", async () => {
  await setup();
  await changeName("Getrak teste");
  for (const [label, value] of [
    ["ID do cliente Getrak (opcional)", "client-17"],
    ["ID do veículo Getrak (opcional)", "vehicle-42"],
  ]) {
    const input = [...document.querySelectorAll<HTMLInputElement>("input")].find((item) =>
      item.closest("label")?.textContent?.includes(label),
    );
    expect(input).toBeDefined();
    await React.act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const timezone = [...document.querySelectorAll<HTMLSelectElement>("select")].find((item) =>
    item.closest("label")?.textContent?.includes("Fuso horário da Getrak"),
  );
  expect(timezone).toBeDefined();
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(
      timezone,
      "America/Sao_Paulo",
    );
    timezone!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const payload = api.save.mock.calls[0][3];
  expect(payload).toMatchObject({
    clientId: "client-17",
    vehicleId: "vehicle-42",
    timeZone: "America/Sao_Paulo",
  });
  expect(payload).not.toHaveProperty("centralToken");
  expect(payload).not.toHaveProperty("username");
  expect(payload).not.toHaveProperty("central");
  expect(payload).not.toHaveProperty("password");
});
it("tests SSX credentials through the dedicated API while keeping the provider immutable", async () => {
  api.testSsxConnection.mockResolvedValue({
    authenticated: true,
    queryAccepted: true,
    rowsObserved: 2,
    checkedAt: "2026-12-09T12:00:00.000Z",
  });
  await setup({
    tenantId: "synthetic-tenant",
    id: "ssx-a",
    name: "SSX",
    provider: "ssx",
    mode: "api",
    revision: 1,
    credentialConfigured: false,
  });
  expect(document.body.textContent).toContain(
    "A SSX autentica no serviço oficial e consulta ocorrências de regras por intervalo.",
  );
  expect(button("Testar conexão").disabled).toBe(false);
  expect(button("Iniciar recebimento").disabled).toBe(true);
  const provider = [...document.querySelectorAll<HTMLSelectElement>("select")].find((item) =>
    [...item.options].some((option) => option.value === "ssx"),
  );
  expect(provider?.disabled).toBe(true);
  const credentials = {
    username: "cliente@example.test",
    password: "mock-value",
    hashCentral: "central-test",
    hashAuth: "auth-test",
    clientIntegrationCodeBus: "client-test",
  };
  for (const [label, value] of Object.entries({
    "Usuário SSX": credentials.username,
    "Senha SSX": credentials.password,
    "Hashcentral (se o usuário não for e-mail)": credentials.hashCentral,
    "HashAuth da integração": credentials.hashAuth,
    "Código de integração do cliente (opcional)": credentials.clientIntegrationCodeBus,
  })) {
    const input = [...document.querySelectorAll<HTMLInputElement>("input")].find((item) =>
      item.closest("label")?.textContent?.includes(label),
    )!;
    expect(input).toBeDefined();
    await React.act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await click("Testar conexão");
  expect(api.saveSsxCredentials).toHaveBeenCalledWith("ssx-a", credentials);
  expect(api.testSsxConnection).toHaveBeenCalledWith("ssx-a");
  expect(api.save).not.toHaveBeenCalled();
});
it("preserves the saved revision and does not close after a conflicting edit", async () => {
  api.save.mockRejectedValue(new Error("O registro mudou. Atualize antes de salvar."));
  const saved = await setup({
    tenantId: "synthetic-tenant",
    id: "connection-a",
    name: "Getrak",
    provider: "getrak",
    mode: "api",
    baseUrl: "",
    intervalMinutes: 60,
    notes: "",
    revision: 7,
  });
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.save.mock.calls[0].slice(0, 3)).toEqual(["integrations", "connection-a", 7]);
  expect(saved).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("O registro mudou");
});
it("offers a read-only connection view without a save action", async () => {
  await setup(
    {
      tenantId: "synthetic-tenant",
      id: "connection-a",
      name: "SSX",
      provider: "ssx",
      mode: "webhook",
      revision: 1,
    },
    true,
  );
  expect(button("Salvar configuração")).toBeUndefined();
  expect([...document.querySelectorAll<HTMLInputElement>("input")].every((x) => x.disabled)).toBe(
    true,
  );
});

it("keeps the vehicle form flat, switches the single identification field and leaves origin last", async () => {
  await React.act(() =>
    root.render(
      <ResourceForm
        kind="vehicles"
        record={null}
        readOnly={false}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    ),
  );
  expect(document.querySelector('[role="tablist"]')).toBeNull();
  expect(document.querySelector("form")!.textContent).not.toContain("Dados gerais");
  expect([...document.querySelectorAll("label")].some((x) => x.textContent === "Placa *")).toBe(
    true,
  );
  const toggle = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Veículo sem placa"]',
  )!;
  await React.act(() => toggle.click());
  expect([...document.querySelectorAll("label")].some((x) => x.textContent === "Nome *")).toBe(
    true,
  );
  expect([...document.querySelectorAll("label")].some((x) => x.textContent === "Placa *")).toBe(
    false,
  );
  const text = document.querySelector("form")!.textContent!;
  for (const [a, b] of [
    ["Categoria", "Cliente"],
    ["Cliente", "Motorista"],
    ["Motorista", "Rastreador"],
    ["Rastreador", "Chassi"],
    ["Chassi", "Plataforma de origem"],
    ["Plataforma de origem", "Identificador na origem"],
  ])
    expect(text.indexOf(a)).toBeLessThan(text.indexOf(b));
  expect([...document.querySelectorAll("select option")].map((x) => x.textContent)).toEqual(
    expect.arrayContaining(["Moto", "Jetski", "Passeio", "Camionete", "Caminhão"]),
  );
});
it("saves the unified identifier, unplated flag without removed registration fields", async () => {
  await React.act(() =>
    root.render(
      <ResourceForm
        kind="vehicles"
        record={{
          id: "v",
          name: "",
          identification: "Lancha azul",
          withoutPlate: true,
          category: "jetski",
          customerId: "c",
          integrationId: "i",
          externalId: "e",
          active: true,
          revision: 2,
          tenantId: "t",
        }}
        readOnly={false}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    ),
  );
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const data = api.save.mock.calls[0][3];
  expect(data).toMatchObject({ identification: "Lancha azul", withoutPlate: true });
  expect(data).not.toHaveProperty("name");
  expect(data).not.toHaveProperty("plate");
  expect(data).not.toHaveProperty("renavan");
  expect(data).not.toHaveProperty("integrationId");
  expect(data).not.toHaveProperty("externalId");
});

it.each([
  ["abc1234", false, "ABC-1234"],
  ["abc-1234", false, "ABC-1234"],
  ["abc1d23", false, "ABC1D23"],
  ["ABC-1D23", false, "ABC-1D23"],
  ["Barco azul", true, "Barco azul"],
  ["abc1234", true, "abc1234"],
  ["abc1d23", true, "abc1d23"],
  ["invalida", false, "invalida"],
])(
  "formats identification on blur: %s (withoutPlate=%s)",
  async (value, withoutPlate, expected) => {
    await React.act(() =>
      root.render(
        <ResourceForm
          kind="vehicles"
          record={{
            id: "v",
            name: "",
            tenantId: "t",
            identification: value,
            withoutPlate,
            customerId: "c",
            active: true,
            revision: 1,
          }}
          readOnly={false}
          onClose={() => {}}
          onSaved={async () => {}}
        />,
      ),
    );
    const field = [...document.querySelectorAll("label")]
      .find((x) => x.textContent === (withoutPlate ? "Nome *" : "Placa *"))!
      .querySelector("input")!;
    await React.act(() => field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(field.value).toBe(expected);
  },
);

it("rejects invalid plate on blur and submit, with an accessible format explanation", async () => {
  await React.act(() =>
    root.render(
      <ResourceForm
        kind="vehicles"
        record={{
          id: "v",
          name: "",
          tenantId: "t",
          identification: "ABC12D3",
          withoutPlate: false,
          customerId: "c",
          revision: 1,
        }}
        readOnly={false}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    ),
  );
  const field = [...document.querySelectorAll("label")]
    .find((x) => x.textContent === "Placa *")!
    .querySelector("input")!;
  expect(field.maxLength).toBe(8);
  await React.act(() => field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toContain(
    "Mercosul, sem hífen",
  );
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.save).not.toHaveBeenCalled();
});

it("removes the plate hyphen when switching to without plate and keeps the name unmasked", async () => {
  await React.act(() =>
    root.render(
      <ResourceForm
        kind="vehicles"
        record={{
          id: "v",
          name: "",
          tenantId: "t",
          identification: "ABC-1234",
          withoutPlate: false,
          customerId: "c",
          revision: 1,
        }}
        readOnly={false}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    ),
  );
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Veículo sem placa"]')!.click(),
  );
  const field = [...document.querySelectorAll("label")]
    .find((x) => x.textContent === "Nome *")!
    .querySelector("input")!;
  expect(field.value).toBe("ABC1234");
  expect(field.maxLength).toBe(191);
  await React.act(() => field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  expect(field.value).toBe("ABC1234");
  expect(field.getAttribute("aria-invalid")).toBeNull();
});

it("shows the Getrak setup fields together without tabs or a generic credential editor", async () => {
  await React.act(() =>
    root.render(
      <ResourceForm
        kind="integrations"
        record={null}
        readOnly={false}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    ),
  );
  expect(document.querySelector('[role="tablist"]')).toBeNull();
  for (const label of [
    "Nome *",
    "Plataforma *",
    "Forma de integração *",
    "Intervalo de consulta (minutos) *",
    "Chave única da central",
    "ID do cliente Getrak (opcional)",
    "ID do veículo Getrak (opcional)",
    "Fuso horário da Getrak",
  ])
    expect(document.body.textContent).toContain(label);
  expect(document.body.textContent).toContain("A credencial é cifrada e nunca volta na consulta");
  expect(api.save).not.toHaveBeenCalled();
});

it("omits observations even when editing a legacy integration", async () => {
  await setup({
    tenantId: "synthetic-tenant",
    id: "legacy",
    name: "Getrak",
    provider: "getrak",
    mode: "api",
    intervalMinutes: 60,
    revision: 1,
    notes: "legacy observations",
  });
  expect(document.body.textContent).not.toContain("Observações");
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.save.mock.calls[0][3]).not.toHaveProperty("notes");
});

it("reports every missing vehicle field together before attempting a save", async () => {
  const { toast } = await import("sonner");
  const error = vi.spyOn(toast, "error");
  await React.act(() =>
    root.render(
      <ResourceForm
        kind="vehicles"
        record={null}
        readOnly={false}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    ),
  );
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const call = error.mock.calls.find(([title]) => title === "Preencha os campos obrigatórios:");
  expect(call).toBeDefined();
  const description = (
    call![1] as {
      description: React.ReactElement<{ children: React.ReactElement<{ children: string }>[] }>;
    }
  ).description;
  expect(description.props.children.map((item) => item.props.children)).toEqual([
    "Placa",
    "Cliente",
  ]);
  expect(api.save).not.toHaveBeenCalled();
  expect(document.querySelector('input[aria-invalid="true"]')).not.toBeNull();
  error.mockRestore();
});
