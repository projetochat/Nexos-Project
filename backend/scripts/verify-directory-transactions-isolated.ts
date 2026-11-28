import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, access } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import type { AuthenticatedUser, JwtPayload } from "../src/auth/auth.types";
import { AuthService } from "../src/auth/auth.service";
import { JwtService } from "@nestjs/jwt";
import { ConversationPurgeService } from "../src/conversations/conversation-purge.service";
import { MessagingMediaStorageService } from "../src/messaging/media/messaging-media-storage.service";
import { MessagingMediaCleanupService } from "../src/messaging/messaging-media-cleanup.service";
import { ContactManagementService } from "../src/crm/contact-management.service";
import { LocationsService } from "../src/locations/locations.service";
import { DirectoryTagsService } from "../src/crm/directory-tags.service";
import { DirectoryDepartmentsService } from "../src/departments/directory-departments.service";
import { ChatSystemMessageParticipant } from "../src/conversations/chat-system-message.participant";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { DirectoryRemoteBridge } from "../src/directory/directory-remote-bridge";
import { directoryCommandBoundary } from "../src/directory/directory-command-boundary";
async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient(),
    root = await mkdtemp(join(tmpdir(), "directory-media-"));
  process.env.TRIXUS_MESSAGE_STORAGE_LOCAL_PATH = root;
  try {
    const [m] = await db.$queryRaw<
      Array<{ value: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS value`;
    assert.equal(m.value, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(m.value, /^[a-f0-9]{48}$/);
    const tenant = await db.tenant.create({
      data: { name: "Transactions fixture", slug: "directory-tx-" + randomUUID() },
    });
    const user = await db.user.create({
      data: {
        email: randomUUID() + "@architecture.invalid",
        name: "Fixture",
        passwordHash: "unchanged",
      },
    });
    const role = await db.role.create({
      data: { tenantId: tenant.id, key: "tenant_admin", name: "Admin", system: true },
    });
    const member = await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: user.id, roleId: role.id },
    });
    const current: AuthenticatedUser = {
      userId: user.id,
      tenantId: tenant.id,
      membershipId: member.id,
      roleId: role.id,
      roleKey: "tenant_admin",
      platformRole: "USER",
      permissions: [],
      connectionIds: null,
      chatDepartmentIds: null,
      chatScopes: null,
    };
    const customer = await db.customer.create({
        data: { tenantId: tenant.id, name: "Fixture customer" },
      }),
      branch = await db.customerBranch.create({
        data: {
          tenantId: tenant.id,
          customerId: customer.id,
          name: "Main",
          city: "Fixture",
          state: "PF",
        },
      });
    const contacts = await Promise.all(
      ["5511991112222", "5511991113333"].map((phone) =>
        db.contact.create({
          data: {
            tenantId: tenant.id,
            name: "Fixture",
            phone,
            normalizedPhone: phone,
            customerId: customer.id,
          },
        }),
      ),
    );
    const accesses = await Promise.all(
      contacts.map((c, i) =>
        db.customerPortalAccess.create({
          data: {
            tenantId: tenant.id,
            customerId: customer.id,
            contactId: c.id,
            membershipId: member.id,
            userId: user.id,
            login: user.email,
            accessProfile: "FULL_ACCESS",
            branchId: branch.id,
          },
        }),
      ),
    );
    const sessions = await Promise.all(
      accesses.map((a) =>
        db.authSession.create({
          data: {
            userId: user.id,
            tenantId: tenant.id,
            membershipId: member.id,
            portalAccessId: a.id,
            expiresAt: new Date(Date.now() + 600000),
          },
        }),
      ),
    );
    const internal = await db.authSession.create({
      data: {
        userId: user.id,
        tenantId: tenant.id,
        membershipId: member.id,
        expiresAt: new Date(Date.now() + 600000),
      },
    });
    const auth = new AuthService(db as never, new JwtService(), new ConfigService());
    const payload = (index: number): JwtPayload => ({
      sub: user.id,
      tenantId: tenant.id,
      membershipId: member.id,
      roleId: role.id,
      roleKey: "customer_portal",
      platformRole: "USER",
      surface: "tenant",
      aud: "trixus-tenant",
      typ: "access",
      sid: sessions[index].id,
      portalAccessId: accesses[index].id,
    });
    await auth.assertAccessSession(payload(0));
    await auth.assertAccessSession(payload(1));
    const storage = new MessagingMediaStorageService(),
      purge = new ConversationPurgeService(db as never, storage);
    const conversation = await db.conversation.create({
      data: { tenantId: tenant.id, contactId: contacts[0].id, status: "FECHADA" },
    });
    const media = await storage.storeDownloaded({
      tenantId: tenant.id,
      conversationId: conversation.id,
      body: Buffer.from("fixture document"),
      mimeType: "text/plain",
      fileName: "fixture.txt",
      messageType: "DOCUMENT",
    });
    const message = await db.message.create({
      data: {
        tenantId: tenant.id,
        conversationId: conversation.id,
        direction: "INBOUND",
        type: "DOCUMENT",
        content: "Fixture",
        mediaStorageKey: media.objectKey,
      },
    });
    // A new pending message reference invalidates the preview, without changing visible labels.
    const stale = await purge.contactImpact(contacts[0].id, tenant.id);
    const pending = await db.outboxEvent.create({
      data: { tenantId: tenant.id, type: "fixture.pending", aggregateId: message.id, payload: {} },
    });
    assert.equal(
      (await purge.purgeContact(contacts[0].id, stale.snapshotToken, tenant.id)).status,
      "changed",
    );
    await db.outboxEvent.delete({ where: { id: pending.id } });
    // Final DELETE failure rolls back cascades, revocation and any cleanup obligation.
    const preview = await purge.contactImpact(contacts[0].id, tenant.id);
    await db.$executeRawUnsafe(
      `CREATE FUNCTION directory_tx_skip() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id='${contacts[0].id}' THEN RETURN NULL; END IF; RETURN OLD; END $$`,
    );
    await db.$executeRawUnsafe(
      "CREATE TRIGGER directory_tx_skip BEFORE DELETE ON contacts FOR EACH ROW EXECUTE FUNCTION directory_tx_skip()",
    );
    try {
      assert.equal(
        (await purge.purgeContact(contacts[0].id, preview.snapshotToken, tenant.id)).status,
        "changed",
      );
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER directory_tx_skip ON contacts");
      await db.$executeRawUnsafe("DROP FUNCTION directory_tx_skip()");
    }
    assert.equal(await db.message.count({ where: { id: message.id } }), 1);
    await access(join(root, media.objectKey));
    await auth.assertAccessSession(payload(0));
    assert.equal(
      await db.outboxEvent.count({
        where: { tenantId: tenant.id, type: "messaging.media.cleanup.requested" },
      }),
      0,
    );
    // Cleanup fails after commit, and the existing real processor resumes the persisted obligation.
    const failing = new ConversationPurgeService(
      db as never,
      {
        deleteObject: async () => {
          throw new Error("Synthetic storage failure");
        },
      } as never,
    );
    const deletion = await failing.purgeContact(
      contacts[0].id,
      (await purge.contactImpact(contacts[0].id, tenant.id)).snapshotToken,
      tenant.id,
    );
    assert.equal(deletion.status, "deleted");
    assert.equal("cleanup" in deletion && deletion.cleanup, "pending");
    await access(join(root, media.objectKey));
    const obligation = await db.outboxEvent.findFirstOrThrow({
      where: { tenantId: tenant.id, type: "messaging.media.cleanup.requested" },
    });
    assert.equal(obligation.status, "PENDING");
    await assert.rejects(auth.assertAccessSession(payload(0)));
    await auth.assertAccessSession(payload(1));
    await auth.assertAccessSession({
      ...payload(1),
      portalAccessId: undefined,
      sid: internal.id,
      roleKey: "tenant_admin",
    });
    const cleanup = new MessagingMediaCleanupService(db as never, storage);
    assert.equal(await cleanup.process(obligation.id), true);
    await assert.rejects(access(join(root, media.objectKey)));
    assert.equal(
      (await db.outboxEvent.findUniqueOrThrow({ where: { id: obligation.id } })).status,
      "PROCESSED",
    );
    assert.equal(
      (await db.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash,
      "unchanged",
    );
    // Outbox failure must cancel the cadastral operation, including history and transfer.
    const bridge = new DirectoryRemoteBridge(new ConfigService(), db as never),
      tags = directoryCommandBoundary(
        db as never,
        bridge,
        ["assign", "remove"],
        (p, e) => new DirectoryTagsService(p, e),
      );
    const tag = await db.tag.create({
      data: { tenantId: tenant.id, name: "Fixture tag", normalizedName: "fixture tag" },
    });
    const source = await db.department.create({ data: { tenantId: tenant.id, name: "Source" } }),
      destination = await db.department.create({
        data: { tenantId: tenant.id, name: "Destination" },
      });
    const open = await db.conversation.create({
      data: {
        tenantId: tenant.id,
        contactId: contacts[1].id,
        departmentId: source.id,
        status: "ABERTA",
      },
    });
    const departments = directoryCommandBoundary(
      db as never,
      bridge,
      ["deactivateWithMigration", "update"],
      (p, e) =>
        new DirectoryDepartmentsService(
          p,
          new PlanEntitlementService(p),
          new ChatSystemMessageParticipant(),
          e,
        ),
    );
    await db.$executeRawUnsafe(
      "CREATE FUNCTION directory_tx_outbox_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.type='directory.event.publish.requested' THEN RAISE EXCEPTION 'Synthetic intention failure'; END IF; RETURN NEW; END $$",
    );
    await db.$executeRawUnsafe(
      "CREATE TRIGGER directory_tx_outbox_fail BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION directory_tx_outbox_fail()",
    );
    try {
      await assert.rejects(tags.assign(contacts[1].id, tag.id, current));
      assert.equal(
        await db.contactTag.count({ where: { contactId: contacts[1].id, tagId: tag.id } }),
        0,
      );
      await assert.rejects(
        departments.deactivateWithMigration(
          source.id,
          { targets: [{ departmentId: destination.id }] },
          current,
        ),
      );
      assert.equal(
        (await db.department.findUniqueOrThrow({ where: { id: source.id } })).active,
        true,
      );
      assert.equal(
        (await db.conversation.findUniqueOrThrow({ where: { id: open.id } })).departmentId,
        source.id,
      );
      assert.equal(await db.message.count({ where: { conversationId: open.id } }), 0);
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER directory_tx_outbox_fail ON outbox_events");
      await db.$executeRawUnsafe("DROP FUNCTION directory_tx_outbox_fail()");
    }
    await departments.deactivateWithMigration(
      source.id,
      { targets: [{ departmentId: destination.id }] },
      current,
    );
    assert.equal(
      (await db.department.findUniqueOrThrow({ where: { id: source.id } })).active,
      false,
    );
    const transferred = await db.conversation.findUniqueOrThrow({ where: { id: open.id } }),
      history = await db.message.findFirstOrThrow({ where: { conversationId: open.id } });
    assert.equal(transferred.departmentId, destination.id);
    assert.equal(history.direction, "SYSTEM");
    assert.equal(transferred.lastMessagePreview, history.content);
    assert.equal(transferred.lastMessageAt?.getTime(), history.createdAt.getTime());
    assert.equal(
      await db.outboxEvent.count({
        where: { tenantId: tenant.id, type: "directory.event.publish.requested", status: "FAILED" },
      }),
      2,
    );
    // Final tag deletion error rolls back both FK links and the textual campaign audience.
    const connection = await db.messagingConnection.create({
      data: { tenantId: tenant.id, name: "Fixture", providerType: "EVOLUTION" },
    });
    const campaign = await db.campaign.create({
      data: {
        tenantId: tenant.id,
        name: "Fixture",
        messageText: "Fixture",
        connectionId: connection.id,
        audienceType: "TAGS",
        audienceTagIds: [tag.id],
      },
    });
    await db.contactTag.create({
      data: { tenantId: tenant.id, contactId: contacts[1].id, tagId: tag.id },
    });
    const plainTags = new DirectoryTagsService(db as never, bridge),
      tagPreview = await plainTags.deletionPreview(tag.id, current);
    await db.$executeRawUnsafe(
      "CREATE FUNCTION directory_tx_tag_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic final tag failure'; END $$",
    );
    await db.$executeRawUnsafe(
      "CREATE TRIGGER directory_tx_tag_fail BEFORE DELETE ON tags FOR EACH ROW EXECUTE FUNCTION directory_tx_tag_fail()",
    );
    try {
      await assert.rejects(
        plainTags.archive(tag.id, { snapshotToken: tagPreview.snapshotToken }, current),
      );
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER directory_tx_tag_fail ON tags");
      await db.$executeRawUnsafe("DROP FUNCTION directory_tx_tag_fail()");
    }
    assert.equal(
      await db.contactTag.count({ where: { contactId: contacts[1].id, tagId: tag.id } }),
      1,
    );
    assert.deepEqual(
      (await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).audienceTagIds,
      [tag.id],
    );
    // Inactivation revokes only its Portal binding; archival remains denied by the existing guard.
    const third = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Third",
        phone: "5511991115555",
        normalizedPhone: "5511991115555",
        customerId: customer.id,
      },
    });
    const thirdAccess = await db.customerPortalAccess.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        contactId: third.id,
        membershipId: member.id,
        userId: user.id,
        login: user.email,
        accessProfile: "FULL_ACCESS",
        branchId: branch.id,
      },
    });
    const thirdSession = await db.authSession.create({
      data: {
        userId: user.id,
        tenantId: tenant.id,
        membershipId: member.id,
        portalAccessId: thirdAccess.id,
        expiresAt: new Date(Date.now() + 600000),
      },
    });
    const thirdPayload = { ...payload(1), sid: thirdSession.id, portalAccessId: thirdAccess.id };
    await auth.assertAccessSession(thirdPayload);
    const contactsService = directoryCommandBoundary(
      db as never,
      bridge,
      ["createContact", "updateContact", "updateContactCustomer"],
      (p, e) =>
        new ContactManagementService(
          p,
          e,
          new PlanEntitlementService(p),
          bridge,
          bridge,
          purge,
          new LocationsService(p),
        ),
    );
    await contactsService.updateContact(third.id, { active: false }, current);
    await assert.rejects(auth.assertAccessSession(thirdPayload));
    assert.ok(
      (await db.authSession.findUniqueOrThrow({ where: { id: thirdSession.id } })).revokedAt,
    );
    await auth.assertAccessSession(payload(1));
    assert.equal(
      (await db.customerPortalAccess.findUniqueOrThrow({ where: { id: accesses[1].id } })).active,
      true,
    );
    await contactsService.bulkUpdateContacts({ contactIds: [third.id], delete: true }, current);
    assert.ok((await db.contact.findUniqueOrThrow({ where: { id: third.id } })).archivedAt);
    await auth.assertAccessSession(payload(1));
    // Department deletion rolls back memberships, foreign keys and textual role/invitation scopes.
    await db.contact.update({ where: { id: contacts[1].id }, data: { departmentId: source.id } });
    await db.departmentMembership.create({
      data: { tenantId: tenant.id, departmentId: source.id, membershipId: member.id },
    });
    const metadata = {
      departmentIds: [source.id, destination.id],
      favoriteDepartmentId: source.id,
    };
    await db.role.update({ where: { id: role.id }, data: { metadata } });
    const invitation = await db.userInvitation.create({
      data: {
        tenantId: tenant.id,
        email: "invitation@architecture.invalid",
        roleId: role.id,
        departmentIds: [source.id],
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 600000),
      },
    });
    const departmentPreview = await departments.deletionPreview(source.id, current);
    await db.$executeRawUnsafe(
      "CREATE FUNCTION directory_tx_department_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic final department failure'; END $$",
    );
    await db.$executeRawUnsafe(
      "CREATE TRIGGER directory_tx_department_fail BEFORE DELETE ON departments FOR EACH ROW EXECUTE FUNCTION directory_tx_department_fail()",
    );
    try {
      await assert.rejects(
        departments.remove(source.id, { snapshotToken: departmentPreview.snapshotToken }, current),
      );
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER directory_tx_department_fail ON departments");
      await db.$executeRawUnsafe("DROP FUNCTION directory_tx_department_fail()");
    }
    assert.equal(
      (await db.contact.findUniqueOrThrow({ where: { id: contacts[1].id } })).departmentId,
      source.id,
    );
    assert.equal(await db.departmentMembership.count({ where: { departmentId: source.id } }), 1);
    assert.deepEqual(
      (await db.role.findUniqueOrThrow({ where: { id: role.id } })).metadata,
      metadata,
    );
    assert.deepEqual(
      (await db.userInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).departmentIds,
      [source.id],
    );
    assert.equal(
      (
        await departments.remove(
          source.id,
          { snapshotToken: departmentPreview.snapshotToken },
          current,
        )
      ).status,
      "deleted",
    );
    assert.equal(
      (await db.contact.findUniqueOrThrow({ where: { id: contacts[1].id } })).departmentId,
      null,
    );
    assert.equal(await db.departmentMembership.count({ where: { departmentId: source.id } }), 0);
    assert.deepEqual(
      (await db.userInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).departmentIds,
      [],
    );
    assert.deepEqual((await db.role.findUniqueOrThrow({ where: { id: role.id } })).metadata, {
      departmentIds: [destination.id],
      favoriteDepartmentId: null,
    });
    // A real concurrent FK writer commits while deletion waits for the contact row lock.
    const concurrent = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Concurrent",
        phone: "5511991114444",
        normalizedPhone: "5511991114444",
      },
    });
    const concurrentPreview = await purge.contactImpact(concurrent.id, tenant.id);
    let locked!: () => void, release!: () => void;
    const lockReady = new Promise<void>((resolve) => {
        locked = resolve;
      }),
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
    const writer = db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM contacts WHERE id=${concurrent.id} FOR UPDATE`;
        locked();
        await gate;
        await tx.contactTag.create({
          data: { tenantId: tenant.id, contactId: concurrent.id, tagId: tag.id },
        });
      },
      { timeout: 10000 },
    );
    await lockReady;
    const deletionRace = purge.purgeContact(
      concurrent.id,
      concurrentPreview.snapshotToken,
      tenant.id,
    );
    let waiting = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const rows = await db.$queryRaw<
        Array<{ n: bigint }>
      >`SELECT count(*) AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE%'`;
      if (Number(rows[0].n) > 0) {
        waiting = true;
        break;
      }
      await delay(10);
    }
    release();
    await writer;
    assert.equal(waiting, true, "Deletion must actually wait for the row lock");
    assert.equal((await deletionRace).status, "changed");
    assert.equal(await db.contact.count({ where: { id: concurrent.id } }), 1);
    assert.equal(await db.contactTag.count({ where: { contactId: concurrent.id } }), 1);
    console.log(
      JSON.stringify({
        result: "DIRECTORY_TRANSACTIONS_ISOLATED_PASSED",
        finalFailureRollback: true,
        staleMessageReference: true,
        realConcurrentWriterRefused: true,
        portalBindingIsolation: true,
        inactivationAndArchiveIsolation: true,
        realMediaRecovery: true,
        transactionalEventIntent: true,
        transferHistoryAtomic: true,
        textualAudienceRollback: true,
        departmentReferencesRollbackAndCleanup: true,
        currentEnvironmentsChanged: false,
      }),
    );
  } finally {
    await db.$disconnect();
    await rm(root, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
