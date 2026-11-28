import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { ContactReadService } from "../src/crm/contact-read.service";

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
  const db = new PrismaClient();
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string | null; server: string | null }>
    >`
      SELECT current_database() AS database,
      current_setting('trixus.architecture_disposable',true) AS marker,
      host(inet_server_addr()) AS server`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.server, "127.0.0.1");
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomUUID();
    const a = await db.tenant.create({
      data: { name: "Synthetic reads A", slug: "reads-a-" + suffix },
    });
    const b = await db.tenant.create({
      data: { name: "Synthetic reads B", slug: "reads-b-" + suffix },
    });
    const customer = await db.customer.create({
      data: { tenantId: a.id, name: "Synthetic customer" },
    });
    const department = await db.customerDepartment.create({
      data: { tenantId: a.id, customerId: customer.id, name: "Synthetic department" },
    });
    const contact = await db.contact.create({
      data: {
        tenantId: a.id,
        customerId: customer.id,
        customerDepartmentId: department.id,
        name: "Synthetic contact",
        phone: "synthetic-contact",
        normalizedPhone: "synthetic-contact",
        instance: "legacy-instance",
      },
    });
    const archived = await db.contact.create({
      data: {
        tenantId: a.id,
        name: "Archived synthetic",
        phone: "synthetic-archived",
        normalizedPhone: "synthetic-archived",
        archivedAt: new Date(),
      },
    });
    const field = await db.contactCustomField.create({
      data: {
        tenantId: a.id,
        label: "Synthetic field",
        normalizedName: "synthetic field",
        variableKey: "synthetic_field",
        type: "TEXT",
      },
    });
    await db.contactCustomFieldValue.create({
      data: { tenantId: a.id, contactId: contact.id, fieldId: field.id, value: "synthetic value" },
    });
    const connection = await db.messagingConnection.create({
      data: {
        tenantId: a.id,
        name: "Synthetic instance",
        providerType: "EVOLUTION",
        status: "CONNECTED",
      },
    });
    await db.messagingConnection.create({
      data: {
        tenantId: b.id,
        name: "Other tenant instance",
        providerType: "EVOLUTION",
        status: "CONNECTED",
      },
    });
    const before = {
      outbox: await db.outboxEvent.count(),
      messages: await db.message.count(),
      sessions: await db.authSession.count(),
    };
    const service = new ContactReadService(db as never);
    const current = { tenantId: a.id, roleKey: "agent", permissions: ["contacts.read"] } as never;
    const result = await service.findContact(contact.id, current);
    assert.equal(result.nome, "Synthetic contact");
    assert.deepEqual(result.instanceIds, ["legacy-instance"]);
    assert.equal(result.effectiveDepartmentId, department.id);
    assert.equal("customFields" in result, false);
    const privileged = await service.findContact(contact.id, {
      ...(current as object),
      tenantId: a.id,
      roleKey: "tenant_admin",
      permissions: [],
    } as never);
    assert.deepEqual(privileged.customFields, { [field.id]: "synthetic value" });
    await assert.rejects(
      service.findContact(contact.id, { tenantId: b.id } as never),
      (error: { status?: number }) => error.status === 404,
    );
    await assert.rejects(
      service.findContact(archived.id, current),
      (error: { status?: number }) => error.status === 404,
    );
    const options = await service.contactOptions(current);
    assert.deepEqual(
      options.instances.map((item) => item.id),
      [connection.id],
    );
    assert.equal(options.departments[0].contactCount, 1);
    assert.deepEqual(
      {
        outbox: await db.outboxEvent.count(),
        messages: await db.message.count(),
        sessions: await db.authSession.count(),
      },
      before,
    );
    process.stdout.write(
      JSON.stringify({
        result: "DIRECTORY_CONTACT_READS_PG_PASSED",
        checks: [
          "tenant and archived contact exclusion",
          "additional-field permission and projection",
          "legacy instance fallback",
          "customer department projection",
          "option sets scoped to tenant",
          "no outbox, message or session side effects",
        ],
        limitations: [
          "Service calls against disposable PostgreSQL; not HTTP authentication or SQL least-privilege proof",
          "Full contact list still requires real photo enrichment contract",
          "No current database or routing activation",
        ],
      }) + "\n",
    );
  } finally {
    await db.$disconnect();
  }
}
void main().catch((error) => {
  process.stderr.write(String(error.stack ?? error) + "\n");
  process.exitCode = 1;
});
