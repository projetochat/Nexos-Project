import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import { processingProofDatabase } from "./processing-proof-profile";
import { MessagingOutboundService } from "../src/messaging/messaging-outbound.service";
import { ScheduleExecutorService } from "../src/schedules/schedule-executor.service";
import { CampaignsService } from "../src/campaigns/campaigns.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { createLeadNotifications } from "../src/notifications/lead-notification.participant";
import { deleteContactAtSnapshot } from "../src/directory/contact-deletion.participant";

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL!);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const peers: PrismaClient[] = [];
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(marker.marker, /^[a-f0-9]{48}$/);
    assert.equal(await db.tenant.count(), 0);
    const tenant = await db.tenant.create({
      data: { name: "Reduced profile proof", slug: "reduced-" + randomUUID() },
    });
    const actor = await db.user.create({
      data: {
        email: randomUUID() + "@proof.invalid",
        name: "Synthetic administrator",
        passwordHash: "unused",
        platformRole: "ADMIN",
      },
    });
    const role = await db.role.create({
      data: { tenantId: tenant.id, key: "tenant_admin", name: "Proof administrator" },
    });
    const membership = await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: actor.id, roleId: role.id },
    });
    await new ControlEntitlementsService(db as never).save(
      tenant.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        reason: "Isolated reduced Campaign profile proof",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, true])),
        limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 1000])),
      },
      { userId: actor.id, platformRole: "ADMIN" } as never,
    );
    const connection = await db.messagingConnection.create({
      data: {
        tenantId: tenant.id,
        name: "Synthetic",
        providerType: "DEVELOPMENT",
        status: "CONNECTED",
        serviceEnabled: true,
      },
    });
    const contact = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Recipient",
        phone: "5511999999999",
        normalizedPhone: "5511999999999",
      },
    });
    const conversation = await db.conversation.create({
      data: {
        tenantId: tenant.id,
        contactId: contact.id,
        connectionId: connection.id,
        protocol: "000001",
        assignedMembershipId: membership.id,
        status: "EM_ANDAMENTO",
      },
    });
    const dueAt = new Date(Date.now() - 1000);
    const schedule = await db.schedule.create({
      data: {
        tenantId: tenant.id,
        connectionId: connection.id,
        dueAt,
        executionStatus: "PENDING",
        payload: {
          type: "message",
          conversationId: conversation.id,
          recurrence: "once",
          recipientIds: [],
          content: "Proof @5511999999999",
          status: "pending",
        },
      },
    });
    const scheduler = new PrismaClient({
      datasourceUrl: await processingProofDatabase(db, "chat-schedules"),
    });
    const sender = new PrismaClient({
      datasourceUrl: await processingProofDatabase(db, "chat-outbound"),
      log: [{ emit: "event", level: "query" }],
    });
    sender.$on("query", ({ query }) => {
      if (query.includes("conversation_participants"))
        console.log(JSON.stringify({ mentionProjectionSql: query }));
    });
    peers.push(scheduler, sender);
    await assert.rejects(
      sender.$executeRaw`UPDATE contacts SET name='Forbidden' WHERE id=${contact.id}`,
    );
    await assert.rejects(
      sender.$executeRaw`INSERT INTO contacts(id,"tenantId",name,phone,"normalizedPhone","updatedAt") VALUES(${randomUUID()},${tenant.id},'Forbidden','0','0',CURRENT_TIMESTAMP)`,
    );
    await assert.rejects(
      scheduler.$executeRaw`INSERT INTO schedules(id,"tenantId",payload,"updatedAt") VALUES(${randomUUID()},${tenant.id},'{}'::jsonb,CURRENT_TIMESTAMP)`,
    );
    for (const column of ["connectionId", "dueAt", "createdByMembershipId"])
      await assert.rejects(
        scheduler.$executeRawUnsafe(
          `UPDATE schedules SET "${column}"="${column}" WHERE id=$1`,
          schedule.id,
        ),
      );
    await assert.rejects(
      scheduler.$executeRaw`UPDATE message_reactions SET emoji=emoji WHERE FALSE`,
    );
    let sent = 0;
    let mentions: string[] = [];
    const provider = {
      send: async (command: { mentions?: string[] }) => {
        mentions = command.mentions ?? [];
        sent += 1;
        return { accepted: true, providerMessageId: "synthetic-" + randomUUID() };
      },
    };
    const registry = { resolve: () => provider, assertSupports: () => undefined };
    const dispatcher = { dispatchMessage: async () => undefined };
    const scheduledOutbound = new MessagingOutboundService(
      scheduler as never,
      registry as never,
      dispatcher as never,
    );
    const executor = new ScheduleExecutorService(
      scheduler as never,
      scheduledOutbound,
      { publish: () => undefined } as never,
      new ConfigService(),
    );
    assert.deepEqual(await executor.runOnce(), { scanned: 1, claimed: 1 });
    const queued = await db.schedule.findUniqueOrThrow({
      where: { tenantId_id: { tenantId: tenant.id, id: schedule.id } },
    });
    assert.equal(queued.executionStatus, "QUEUED", queued.lastError ?? "no failure detail");
    assert.ok(queued.messageId);
    const outbound = new MessagingOutboundService(
      sender as never,
      registry as never,
      dispatcher as never,
    );
    assert.deepEqual(
      await sender.conversationParticipant.findMany({
        where: { tenantId: tenant.id, conversationId: conversation.id, active: true },
        select: { externalParticipantId: true, displayName: true, phone: true, lid: true },
      }),
      [],
    );
    await outbound.dispatchQueuedMessage({
      tenantId: tenant.id,
      messageId: queued.messageId,
      attempt: 1,
      finalAttempt: true,
    });
    await outbound.dispatchQueuedMessage({
      tenantId: tenant.id,
      messageId: queued.messageId,
      attempt: 1,
      finalAttempt: true,
    });
    assert.equal(sent, 1);
    assert.deepEqual(mentions, ["5511999999999@s.whatsapp.net"]);
    await assert.rejects(
      sender.$executeRaw`UPDATE conversation_participants SET "displayName"='Forbidden' WHERE FALSE`,
    );
    assert.equal(
      (await db.message.findUniqueOrThrow({ where: { id: queued.messageId } })).status,
      "SENT",
    );
    assert.equal((await executor.reconcileQueued()).completed, 1);
    assert.equal(
      (
        await db.schedule.findUniqueOrThrow({
          where: { tenantId_id: { tenantId: tenant.id, id: schedule.id } },
        })
      ).executionStatus,
      "SENT",
    );
    assert.equal(
      await db.message.count({ where: { tenantId: tenant.id, direction: "OUTBOUND" } }),
      1,
    );
    assert.equal(
      (await db.contact.findUniqueOrThrow({ where: { id: contact.id } })).name,
      "Recipient",
    );
    const notificationPeers: Record<string, PrismaClient> = {};
    for (const service of ["chat", "evolution-ingress", "chat-maintenance"]) {
      const peer = new PrismaClient({ datasourceUrl: await processingProofDatabase(db, service) });
      peers.push(peer);
      notificationPeers[service] = peer;
      const notifications = await createLeadNotifications(
        peer,
        {
          tenantId: tenant.id,
          leadId: randomUUID(),
          connectionId: connection.id,
          departmentId: null,
        },
        [membership.id],
        "Synthetic lead",
      );
      assert.equal(notifications.length, 1);
      await assert.rejects(
        peer.$executeRaw`UPDATE notifications SET body='Forbidden' WHERE id=${notifications[0].id}`,
      );
    }
    const taggedContact = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Cascade contact",
        phone: "5511999999998",
        normalizedPhone: "5511999999998",
      },
    });
    const tag = await db.tag.create({
      data: { tenantId: tenant.id, name: "Synthetic tag", normalizedName: "synthetic tag" },
    });
    await db.contactTag.create({
      data: { tenantId: tenant.id, contactId: taggedContact.id, tagId: tag.id },
    });
    const chatPeer = notificationPeers.chat;
    assert.equal(
      (
        await chatPeer.contactTag.findMany({
          where: { tenantId: tenant.id, contactId: taggedContact.id },
        })
      ).length,
      1,
    );
    for (const sql of [
      'INSERT INTO contact_tags("tenantId","contactId","tagId") SELECT "tenantId","contactId","tagId" FROM contact_tags WHERE FALSE',
      'UPDATE contact_tags SET "tagId"="tagId" WHERE FALSE',
      "DELETE FROM contact_tags WHERE FALSE",
    ])
      await assert.rejects(chatPeer.$executeRawUnsafe(sql));
    assert.equal(
      (
        await deleteContactAtSnapshot(
          chatPeer,
          tenant.id,
          taggedContact.id,
          taggedContact.updatedAt,
        )
      ).count,
      1,
    );
    assert.equal(await db.contactTag.count({ where: { contactId: taggedContact.id } }), 0);
    const campaign = await db.campaign.create({
      data: {
        tenantId: tenant.id,
        connectionId: connection.id,
        name: "Proof Campaign",
        messageText: "Campaign proof",
        audienceType: "ALL",
        status: "RUNNING",
      },
    });
    const recipient = await db.campaignRecipient.create({
      data: {
        tenantId: tenant.id,
        campaignId: campaign.id,
        contactId: contact.id,
        normalizedPhone: contact.normalizedPhone,
        status: "QUEUED",
      },
    });
    const campaignPeer = new PrismaClient({
      datasourceUrl: await processingProofDatabase(db, "campaigns-processor"),
    });
    const taskPeer = new PrismaClient({
      datasourceUrl: await processingProofDatabase(db, "tasks-processor"),
    });
    peers.push(campaignPeer, taskPeer);
    for (const peer of [campaignPeer, taskPeer]) {
      await assert.rejects(
        peer.$executeRaw`INSERT INTO conversation_protocol_counters("tenantId","lastNumber","updatedAt") VALUES(${tenant.id},1,CURRENT_TIMESTAMP)`,
      );
      await assert.rejects(
        peer.$executeRaw`UPDATE conversation_protocol_counters SET "lastNumber"="lastNumber" WHERE "tenantId"=${tenant.id}`,
      );
    }
    const campaigns = new CampaignsService(
      campaignPeer as never,
      new ConfigService(),
      { enqueue: async () => undefined } as never,
      dispatcher as never,
      new PlanEntitlementService(campaignPeer as never),
    );
    // Real PostgreSQL serialization error inside message+outbox commit, never a simulated successful transaction.
    await db.$executeRawUnsafe(
      `CREATE FUNCTION proof_reject_campaign_intent() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF EXISTS (SELECT 1 FROM messages WHERE id=NEW."aggregateId" AND "campaignId"='${campaign.id}') THEN RAISE EXCEPTION 'synthetic precommit serialization failure' USING ERRCODE='40001'; END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(
      "CREATE TRIGGER proof_reject_campaign_intent BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION proof_reject_campaign_intent()",
    );
    await assert.rejects(campaigns.dispatchRecipient(campaign.id, recipient.id, 1));
    assert.equal(await db.message.count({ where: { campaignId: campaign.id } }), 0);
    assert.equal(
      (await db.campaignRecipient.findUniqueOrThrow({ where: { id: recipient.id } })).status,
      "QUEUED",
    );
    await db.$executeRawUnsafe("DROP TRIGGER proof_reject_campaign_intent ON outbox_events");
    await Promise.all([
      campaigns.dispatchRecipient(campaign.id, recipient.id, 2),
      campaigns.dispatchRecipient(campaign.id, recipient.id, 2),
    ]);
    assert.equal(await db.message.count({ where: { campaignId: campaign.id } }), 1);
    const sentRecipient = await db.campaignRecipient.findUniqueOrThrow({
      where: { id: recipient.id },
    });
    assert.ok(sentRecipient.messageId);
    assert.equal(
      await db.outboxEvent.count({ where: { aggregateId: sentRecipient.messageId } }),
      1,
    );
    assert.equal(await db.conversationProtocolCounter.count({ where: { tenantId: tenant.id } }), 0);
    console.log(
      JSON.stringify({
        result: "REDUCED_CHAT_PROFILES_PASSED",
        realPostgres: true,
        actualScheduleAndDispatchServices: true,
        removedWriteCapabilitiesDenied: true,
        providerTransportSynthetic: true,
        duplicateSendSuppressed: true,
        realMentionProjectionRead: true,
        campaignRollbackAndConcurrentClaim: true,
        removedCampaignAndTaskCounterWritesDenied: true,
        notificationProducersAndContactTagCascadePreserved: true,
        currentEnvironmentTouched: false,
      }),
    );
  } finally {
    await Promise.all(peers.map((peer) => peer.$disconnect()));
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
