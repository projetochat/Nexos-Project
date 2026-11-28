import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { ConversationPurgeService } from "../src/conversations/conversation-purge.service";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  try {
    const [m] = await db.$queryRaw<
      Array<{ value: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS value`;
    assert.equal(m.value, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(m.value, /^[a-f0-9]{48}$/);
    const tenant = await db.tenant.create({
        data: { name: "Delete atomic fixture", slug: "delete-" + randomUUID() },
      }),
      contact = await db.contact.create({
        data: {
          tenantId: tenant.id,
          name: "Fixture",
          phone: "5511991112222",
          normalizedPhone: "5511991112222",
        },
      }),
      conversation = await db.conversation.create({
        data: { tenantId: tenant.id, contactId: contact.id, status: "FECHADA" },
      }),
      message = await db.message.create({
        data: {
          tenantId: tenant.id,
          conversationId: conversation.id,
          direction: "INBOUND",
          type: "TEXT",
          content: "Must survive final failure",
        },
      });
    let storageCalls = 0;
    const service = new ConversationPurgeService(
        db as never,
        {
          deleteObject: async () => {
            storageCalls++;
          },
        } as never,
      ),
      preview = await service.contactImpact(contact.id, tenant.id);
    await db.$executeRawUnsafe(
      `CREATE FUNCTION directory_final_delete_skip() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id='${contact.id}' THEN RETURN NULL; END IF; RETURN OLD; END $$`,
    );
    await db.$executeRawUnsafe(
      "CREATE TRIGGER directory_final_delete_skip BEFORE DELETE ON contacts FOR EACH ROW EXECUTE FUNCTION directory_final_delete_skip()",
    );
    try {
      const result = await service.purgeContact(contact.id, preview.snapshotToken, tenant.id);
      assert.equal(result.status, "changed");
      assert.equal(await db.contact.count({ where: { id: contact.id } }), 1);
      assert.equal(
        await db.conversation.count({ where: { id: conversation.id } }),
        1,
        "Final failed delete must rollback prior conversation purge",
      );
      assert.equal(
        await db.message.count({ where: { id: message.id } }),
        1,
        "Final failed delete must rollback prior messages",
      );
      assert.equal(storageCalls, 0);
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER directory_final_delete_skip ON contacts");
      await db.$executeRawUnsafe("DROP FUNCTION directory_final_delete_skip()");
    }
    console.log(
      JSON.stringify({
        result: "DIRECTORY_FINAL_DELETE_ATOMIC_PASSED",
        contractChangedPreserved: true,
        priorCascadesRolledBack: true,
        storageUntouched: true,
        currentEnvironmentsChanged: false,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
