// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const api = vi.hoisted(() => ({ save: vi.fn() }));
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
it("prepares connection metadata while external tests and credential fields remain disabled", async () => {
  await setup();
  expect(document.querySelector("[role=tablist]")).toBeNull();
  expect(button("Testar conexão").disabled).toBe(true);
  expect(document.querySelectorAll('input[type="password"]')).toHaveLength(2);
  expect(
    [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].every(
      (x) => x.disabled,
    ),
  ).toBe(true);
  expect(document.body.textContent).toContain("ainda não estão implementadas");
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

it("shows all integration fields together without tabs and preserves credential protection", async () => {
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
    "Intervalo previsto (minutos) *",
    "URL base HTTPS",
  ])
    expect(document.body.textContent).toContain(label);
  for (const label of ["Chave da API", "Usuário integrador", "Segredo / token"]) {
    const field = [...document.querySelectorAll("label")].find((x) =>
      x.textContent?.startsWith(label),
    )!;
    expect(field.querySelector<HTMLInputElement>("input")!.disabled).toBe(true);
  }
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
