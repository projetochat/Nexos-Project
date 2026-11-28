import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { MetaWebhookController } from "./meta-webhook.controller";
vi.mock("../service-availability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../service-availability")>()),
  withMessagingServiceEnabled: (
    _db: unknown,
    _tenant: string,
    _conn: string,
    action: () => Promise<unknown>,
  ) => action(),
}));
const secret = "synthetic-secret",
  binding = {
    tenant_id: "tenant",
    connection_id: "conn",
    app_key: "app",
    waba_id: "123456",
    phone_id: "1234567",
  };
function event(ids: string[]) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: binding.waba_id,
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: binding.phone_id },
              messages: ids.map((id) => ({
                id,
                from: "5511999999999",
                timestamp: "1795478400",
                type: "text",
                text: { body: "Synthetic" },
              })),
            },
          },
        ],
      },
    ],
  };
}
function fixture() {
  const seen = new Set<string>();
  const store = {
    appForWebhook: vi.fn().mockResolvedValue({ tenant_id: "tenant", id: "app", secret_box: {} }),
    crypto: { open: () => ({ appSecret: secret }) },
    webhookBindings: vi.fn().mockResolvedValue([binding]),
  };
  const runtime = {
    admit: vi.fn(),
    db: {
      message: {
        findFirst: vi.fn(async ({ where }) =>
          seen.has(where.externalMessageId) ? { id: "existing" } : null,
        ),
      },
    },
    load: vi.fn(),
  };
  const inbound = {
    process: vi.fn(async (e) => {
      seen.add(e.externalMessageId);
    }),
  };
  const reactions = { process: vi.fn() },
    statuses = { process: vi.fn() };
  const controller = new MetaWebhookController(
    store as never,
    runtime as never,
    inbound as never,
    reactions as never,
    statuses as never,
  );
  const call = (body: ReturnType<typeof event>, signature?: string) => {
    const rawBody = Buffer.from(JSON.stringify(body));
    return controller.receive(
      "app",
      { body, rawBody } as never,
      signature ?? "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex"),
    );
  };
  return { seen, store, runtime, inbound, controller, call };
}
describe("Meta webhook admission", () => {
  it("does not touch messages for an invalid raw signature", async () => {
    const f = fixture();
    await expect(f.call(event(["one"]), "sha256=" + "0".repeat(64))).rejects.toThrow("Assinatura");
    expect(f.store.webhookBindings).not.toHaveBeenCalled();
    expect(f.inbound.process).not.toHaveBeenCalled();
  });
  it("never accepts a different App/WABA/number tenant from the payload", async () => {
    const f = fixture(),
      body = event(["one"]);
    body.entry[0].id = "999999";
    await expect(f.call({ ...body, tenantId: "other" })).resolves.toMatchObject({ accepted: 0 });
    expect(f.inbound.process).not.toHaveBeenCalled();
  });
  it("replays a partially completed batch without duplicating the first message", async () => {
    const f = fixture();
    f.inbound.process
      .mockImplementationOnce(async (e) => {
        f.seen.add(e.externalMessageId);
      })
      .mockRejectedValueOnce(Error("temporary failure"))
      .mockImplementation(async (e) => {
        f.seen.add(e.externalMessageId);
      });
    await expect(f.call(event(["one", "two"]))).rejects.toThrow("temporary");
    expect([...f.seen]).toEqual(["one"]);
    await expect(f.call(event(["one", "two"]))).resolves.toMatchObject({ accepted: 2 });
    expect([...f.seen]).toEqual(["one", "two"]);
    expect(f.inbound.process).toHaveBeenCalledTimes(3);
    expect(
      f.inbound.process.mock.calls.every(([, options]) => options?.requireMediaReady === true),
    ).toBe(true);
  });
});
