import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContactCatalogService } from "./contact-catalog.service";
const root = "11111111-1111-4111-8111-111111111111";
const client = "22222222-2222-4222-8222-222222222222";
function setup(tenantId = client, features = { chat: true, tickets: true }) {
  vi.stubEnv("TRIXUS_ROOT_TENANT_ID", "");
  const create = vi.fn(async ({ data }) => ({
    ...data,
    id: "field",
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  const findMany = vi.fn().mockResolvedValue([]);
  const prisma = {
    platformSetting: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ key: "root_tenant_registry", value: { tenantId: root } }]),
    },
    contactCustomField: {
      findFirst: vi.fn().mockResolvedValue(null),
      create,
      findMany,
      update: vi.fn(),
    },
  };
  const entitlements = { getEntitlements: vi.fn().mockResolvedValue({ features }) };
  return {
    service: new ContactCatalogService(prisma as never, entitlements as never),
    actor: { tenantId } as never,
    prisma,
    create,
    findMany,
    entitlements,
  };
}
describe("custom field creation target scope", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("keeps Contact creation available to a client tenant", async () => {
    const x = setup();
    await x.service.createContactCustomField(
      { table: "CONTACTS", label: "Código externo", type: "text" },
      x.actor,
    );
    expect(x.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: client, table: "CONTACTS" }),
      }),
    );
    expect(x.entitlements.getEntitlements).not.toHaveBeenCalled();
  });
  it("rejects Customer creation in a client tenant before writes", async () => {
    const x = setup();
    await expect(
      x.service.createContactCustomField(
        { table: "CUSTOMERS", label: "Código externo", type: "text" },
        x.actor,
      ),
    ).rejects.toThrow("tenant raiz");
    expect(x.create).not.toHaveBeenCalled();
  });
  it("allows Customer creation in the registered compatible root", async () => {
    const x = setup(root);
    await x.service.createContactCustomField(
      { table: "CUSTOMERS", label: "Código externo", type: "text" },
      x.actor,
    );
    expect(x.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: root, table: "CUSTOMERS" }),
      }),
    );
  });
  it("does not offer Customer creation when only Chat is enabled", async () => {
    const x = setup(root, { chat: true, tickets: false });
    expect(await x.service.customFieldCreationAccess(x.actor)).toEqual({
      customerFieldsAllowed: false,
    });
  });
  it("rejects Customer creation even in root when only Chat is enabled", async () => {
    const x = setup(root, { chat: true, tickets: false });
    await expect(
      x.service.createContactCustomField(
        { table: "CUSTOMERS", label: "Código externo", type: "text" },
        x.actor,
      ),
    ).rejects.toThrow("tenant raiz");
    expect(x.create).not.toHaveBeenCalled();
  });
  it("keeps maintenance of an existing Customer definition available in its client tenant", async () => {
    const x = setup();
    const existing = {
      id: "field",
      tenantId: client,
      table: "CUSTOMERS",
      label: "Código externo",
      variableKey: "codigo_externo",
      type: "text",
      options: [],
    };
    const db = x.prisma;
    db.contactCustomField.findFirst.mockResolvedValue(existing);
    db.contactCustomField.update = vi.fn().mockResolvedValue({ ...existing, required: true });
    await x.service.updateContactCustomField("field", { required: true }, x.actor);
    expect(db.contactCustomField.update).toHaveBeenCalled();
    expect(x.entitlements.getEntitlements).not.toHaveBeenCalled();
  });
  it("preserves reading existing Customer definitions scoped to the client", async () => {
    const x = setup();
    await x.service.listContactCustomFields(x.actor, "CUSTOMERS");
    expect(x.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: client, archivedAt: null, table: "CUSTOMERS" },
      }),
    );
  });
});
