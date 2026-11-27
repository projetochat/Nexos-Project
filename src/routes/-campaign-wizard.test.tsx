// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  recipients: vi.fn<typeof import("@/lib/trixus-api").campaignApi.recipients>(async () => ({
    items: [],
    total: 0,
    page: 1,
    pageSize: 25,
    totalPages: 1,
  })),
  create: vi.fn(),
  duplicate: vi.fn(),
  campaign: null as
    | (Omit<Partial<import("@/lib/trixus-api").ApiCampaign>, "audience" | "counters"> & {
        audience: Partial<import("@/lib/trixus-api").ApiCampaignAudience>;
        counters: Partial<import("@/lib/trixus-api").ApiCampaignCounters>;
      })
    | null,
  preview: vi.fn(),
  start: vi.fn(),
  schedule: vi.fn(),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: unknown) => options,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: React.PropsWithChildren) => <>{children}</>,
  PageContainer: ({ children }: React.PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("@/lib/session", () => ({
  useSession: (select: (state: unknown) => unknown) =>
    select({ user: { permissions: ["campaigns.create", "campaigns.read"] } }),
}));
vi.mock("@/lib/trixus-api", async (original) => ({
  ...(await original<typeof import("@/lib/trixus-api")>()),
  campaignApi: {
    list: async () => ({ items: mocks.campaign ? [mocks.campaign] : [] }),
    get: async () => mocks.campaign,
    recipients: mocks.recipients,
    duplicate: mocks.duplicate,
    create: mocks.create,
    preview: mocks.preview,
    start: mocks.start,
    capabilities: async () => ({ attachmentsEnabled: true }),
    schedule: mocks.schedule,
  },
  connectionsApi: {
    list: async () => [
      {
        id: "instance",
        name: "Instância teste",
        providerType: "evolution",
        status: "connected",
        serviceEnabled: true,
      },
    ],
  },
  crmApi: {
    listTags: async () => [],
    listContacts: async () => ({ items: [] }),
    listCustomers: async () => ({ items: [] }),
  },
}));
import { Route } from "./chat.campanhas";
it.each([
  { scheduled: false, mime: "" },
  { scheduled: true, mime: "" },
  { scheduled: false, mime: "image/png" },
  { scheduled: false, mime: "audio/mpeg" },
  { scheduled: false, mime: "application/pdf" },
])(
  "guides creation through review without sending (scheduled: %s)",
  async ({ scheduled, mime }) => {
    vi.clearAllMocks();
    mocks.schedule.mockResolvedValue({ id: "new", status: "SCHEDULED" });
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mocks.preview.mockResolvedValue({
      eligibleCount: 1,
      invalidPhoneCount: 0,
      optedOutCount: 0,
      duplicateCount: 0,
      blockedCount: 0,
      sample: [],
    });
    mocks.create.mockResolvedValue({ id: "new", status: "DRAFT" });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const Page = (
      Route as unknown as {
        component: React.ComponentType & { preload?: () => Promise<unknown> };
      }
    ).component;
    await Page.preload?.();
    const button = (text: string) =>
      [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;
    const tick = async () =>
      React.act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    try {
      await React.act(async () =>
        root.render(
          <QueryClientProvider client={qc}>
            <Page />
          </QueryClientProvider>,
        ),
      );
      await tick();
      await React.act(async () => button("Nova campanha").click());
      await tick();
      expect(document.body.textContent).toContain("Etapa 1 de 4");
      const input = document.querySelector('[role="dialog"] input') as HTMLInputElement;
      await React.act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          "Campanha teste",
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      if (mime) {
        const upload = document.querySelector(
          'input[aria-label="Anexar arquivo à campanha"]',
        ) as HTMLInputElement;
        expect(upload.disabled).toBe(false);
        await React.act(async () => {
          Object.defineProperty(upload, "files", {
            configurable: true,
            value: [new File(["synthetic fixture"], "sample", { type: mime })],
          });
          upload.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await tick();
        const text = document.querySelector(
          'textarea[aria-label="Texto WhatsApp"]',
        ) as HTMLTextAreaElement;
        await React.act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
            text,
            "",
          );
          text.dispatchEvent(new Event("input", { bubbles: true }));
        });
      }
      for (let i = 0; i < 2; i++) await React.act(async () => button("Continuar").click());
      expect(document.body.textContent).toContain("Etapa 3 de 4");
      expect(document.body.textContent).toContain("Selecione uma instância");
      if (scheduled) {
        await React.act(async () => button("Escolher data e hora").click());
        const date = document.querySelector('input[type="date"]') as HTMLInputElement;
        const time = document.querySelector(
          'input[aria-label="Hora do agendamento"]',
        ) as HTMLInputElement;
        await React.act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
            date,
            "2027-01-20",
          );
          date.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await React.act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
            time,
            "08:00",
          );
          time.dispatchEvent(new Event("input", { bubbles: true }));
        });
      }
      await React.act(async () => button("Revisar campanha").click());
      await tick();
      expect(document.body.textContent).toContain("Etapa 4 de 4");
      if (!scheduled)
        expect(document.body.textContent).toContain("Rascunho — envio manual após salvar");
      await React.act(async () => button("Voltar").click());
      expect(document.body.textContent).toContain("Etapa 3 de 4");
      await React.act(async () => button("Revisar campanha").click());
      await tick();
      expect(mocks.preview).toHaveBeenCalledTimes(2);
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.start).not.toHaveBeenCalled();
      await React.act(async () =>
        button(scheduled ? "Agendar campanha" : "Criar rascunho").click(),
      );
      await tick();
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Campanha teste",
          connectionId: "instance",
          audience: expect.objectContaining({ type: "ALL" }),
        }),
      );
      expect(mocks.start).not.toHaveBeenCalled();
      if (mime) {
        expect(mocks.create).toHaveBeenCalledWith(
          expect.objectContaining({
            messageText: "",
            attachment: expect.objectContaining({
              fileName: "sample",
              mimeType: mime,
              dataUrl: expect.stringContaining("base64,"),
            }),
          }),
        );
        expect(mocks.preview).toHaveBeenCalledWith(
          expect.objectContaining({
            messageText: "",
            attachment: expect.objectContaining({ mimeType: mime }),
          }),
        );
      }
      if (scheduled)
        expect(mocks.schedule).toHaveBeenCalledWith(
          "new",
          expect.objectContaining({ confirm: true, expectedEligibleCount: 1 }),
        );
      else expect(mocks.schedule).not.toHaveBeenCalled();
    } finally {
      await React.act(async () => root.unmount());
      qc.clear();
      host.remove();
    }
  },
);

it("opens campaign duplication for review and cancel without persistence or sending", async () => {
  const tick = () =>
    React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === text)!;
  vi.clearAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.campaign = {
    id: "source",
    tenantId: "tenant",
    name: "Campanha origem",
    description: "Descrição",
    status: "DRAFT",
    messageText: "Mensagem origem",
    connectionId: "instance",
    audience: { type: "ALL", tagIds: [], customerIds: [], contactIds: [] },
    counters: { eligible: 0, sent: 0, failed: 0, skipped: 0, cancelled: 0 },
    createdAt: "2026-11-14T12:00:00Z",
    updatedAt: "2026-11-14T12:00:00Z",
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const Page = (Route as unknown as { component: React.ComponentType }).component;
  try {
    await React.act(async () =>
      root.render(
        <QueryClientProvider client={qc}>
          <Page />
        </QueryClientProvider>,
      ),
    );
    for (let i = 0; i < 4; i++) await tick();
    await React.act(async () => button("Duplicar").click());
    await tick();
    expect(document.querySelector('[role="dialog"] input')?.getAttribute("value")).toBe(
      "Campanha origem - Cópia",
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.duplicate).not.toHaveBeenCalled();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.schedule).not.toHaveBeenCalled();
    await React.act(async () => button("Cancelar").click());
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.duplicate).not.toHaveBeenCalled();
  } finally {
    await React.act(async () => root.unmount());
    qc.clear();
    host.remove();
    mocks.campaign = null;
  }
});

it("sorts recipients across every page by their visible values and never starts a campaign", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  mocks.campaign = {
    id: "sorting",
    tenantId: "tenant",
    name: "Ordenação",
    status: "DRAFT",
    messageText: "Mensagem",
    audience: { type: "ALL" },
    counters: { eligible: 2, sent: 0, failed: 0, skipped: 0, cancelled: 0 },
    createdAt: "2026-11-17T12:00:00Z",
    updatedAt: "2026-11-17T12:00:00Z",
  };
  const rows = [
    {
      id: "z",
      contactName: "Zélia",
      phoneMasked: "***21",
      status: "PENDING",
      skipReason: null,
      lastErrorCode: null,
      contactId: "contact",
      customerName: null,
      messageId: null,
      attempts: 0,
      createdAt: "2026-11-17T12:00:00Z",
      updatedAt: "2026-11-17T12:00:00Z",
    },
    {
      id: "a",
      contactName: "Ana",
      phoneMasked: "***11",
      status: "PENDING",
      skipReason: null,
      lastErrorCode: null,
      contactId: "contact",
      customerName: null,
      messageId: null,
      attempts: 0,
      createdAt: "2026-11-17T12:00:00Z",
      updatedAt: "2026-11-17T12:00:00Z",
    },
  ];
  mocks.recipients.mockImplementation(async (_id, params = {}) =>
    params.pageSize === 100
      ? {
          items: [rows[(params.page ?? 1) - 1]],
          page: params.page ?? 1,
          pageSize: 100,
          total: 2,
          totalPages: 2,
        }
      : { items: rows, page: 1, pageSize: 25, total: 2, totalPages: 1 },
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host),
    qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const Page = (
    Route as unknown as { component: React.ComponentType & { preload?: () => Promise<unknown> } }
  ).component;
  await Page.preload?.();
  const tick = () =>
    React.act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  try {
    await React.act(async () =>
      root.render(
        <QueryClientProvider client={qc}>
          <Page />
        </QueryClientProvider>,
      ),
    );
    await tick();
    await tick();
    const first = () => host.querySelector("tbody tr td")?.textContent;
    const click = async () => {
      await React.act(async () => {
        (
          host.querySelector('button[aria-label="Ordenar por Contato"]') as HTMLButtonElement
        ).click();
      });
      await tick();
      await tick();
    };
    expect(first()).toContain("Zélia");
    await click();
    expect(first()).toContain("Ana");
    expect(mocks.recipients).toHaveBeenCalledWith("sorting", { page: 2, pageSize: 100 });
    await click();
    expect(first()).toContain("Zélia");
    await click();
    expect(first()).toContain("Zélia");
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.schedule).not.toHaveBeenCalled();
  } finally {
    await React.act(async () => root.unmount());
    qc.clear();
    host.remove();
    mocks.campaign = null;
    mocks.recipients.mockImplementation(async () => ({
      items: [],
      total: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    }));
  }
});
