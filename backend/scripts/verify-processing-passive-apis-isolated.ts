import "reflect-metadata";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
const load = createRequire(__filename);
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    for (const flag of [
      "TRIXUS_QUEUE_ENABLED",
      "TRIXUS_QUEUE_WORKER_ENABLED",
      "TRIXUS_OUTBOX_POLLER_ENABLED",
      "TRIXUS_CHAT_OUTBOUND_ENABLED",
      "TRIXUS_CHAT_MAINTENANCE_ENABLED",
      "TRIXUS_HISTORY_IMPORT_WORKER_ENABLED",
      "TRIXUS_DEFERRED_REPLAY_WORKER_ENABLED",
      "TRIXUS_PENDING_STATUS_WORKER_ENABLED",
      "TRIXUS_DIRECTORY_EVENT_WORKER_ENABLED",
      "TRIXUS_INACTIVITY_POLLER_ENABLED",
      "TRIXUS_SCHEDULE_POLLER_ENABLED",
      "TRIXUS_TASKS_ENABLED",
      "TRIXUS_TASKS_WORKER_ENABLED",
      "TRIXUS_CAMPAIGNS_PROCESSOR_ENABLED",
      "TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED",
      "TRIXUS_TICKETS_PROCESSORS_ENABLED",
      "TRIXUS_TICKET_ATTACHMENT_RECONCILE_ENABLED",
      "TRIXUS_TICKET_ATTACHMENT_RESCAN_ENABLED",
      "TRIXUS_SCHEDULE_PROCESSOR_ENABLED",
      "TRIXUS_INACTIVITY_PROCESSOR_ENABLED",
      "TRIXUS_EVOLUTION_RECONCILIATION_ENABLED",
      "TRIXUS_LOGIN_METRICS_PROCESSOR_ENABLED",
    ])
      process.env[flag] = "true";
    process.env.REDIS_URL = "redis://127.0.0.1:6379/0";
    process.env.TRIXUS_SESSION_CLEANUP_OWNER = "identity-worker";
    const forbidden = new Set([
      "AuthSessionCleanupService",
      "IdentitySessionCleanupWorker",
      "OutboxPollerService",
      "MessagingOutboundWorker",
      "MessagingHistoryImportService",
      "MessagingServicePauseService",
      "MessagingMediaCleanupService",
      "MessagingPendingStatusWorker",
      "CampaignDispatchWorker",
      "DirectoryEventOutboxWorker",
      "DepartmentInactivityClosureService",
      "ScheduleExecutorService",
      "TasksWorker",
      "LoginMetricsDispatcher",
      "EvolutionStartupService",
      "RealtimeIntentWorker",
      "TicketAttachmentCleanupService",
      "TicketProcessorsService",
      "TicketEventOutboxWorker",
      "TicketAttachmentRescanWorker",
      "TicketEmailDeliveryWorker",
      "TicketReconciliationWorker",
    ]);
    const manifest = JSON.parse(
        readFileSync(resolve(__dirname, "../services.manifest.json"), "utf8"),
      ),
      results: string[] = [];
    for (const [name, descriptor] of Object.entries(manifest.services) as Array<
      [string, { processorLanes?: string[]; module: string; moduleExport: string }]
    >) {
      if (descriptor.processorLanes) continue;
      const folder = resolve(__dirname, "../dist-services", name),
        domain = load(resolve(folder, descriptor.module));
      const { createServiceApplication } = load(
        resolve(folder, "service-composition/http-application.js"),
      );
      const app = await createServiceApplication(domain[descriptor.moduleExport], {
        bodyLimit: "100mb",
        urlencoded: true,
      });
      try {
        await app.init();
        for (const module of app.container.getModules().values())
          for (const provider of module.providers.values()) {
            const instance = provider.instance,
              actual = instance?.constructor?.name;
            if (actual === "RealtimeGateway")
              assert.equal(name, "realtime", "Gateway registered outside its transport owner");
            if (instance)
              for (
                let prototype = Object.getPrototypeOf(instance);
                prototype;
                prototype = Object.getPrototypeOf(prototype)
              ) {
                const inherited = prototype.constructor?.name;
                if (inherited)
                  assert.equal(
                    forbidden.has(inherited),
                    false,
                    name + " implicitly registered " + actual + " / " + inherited,
                  );
              }
          }

        results.push(name);
      } finally {
        await app.close();
      }
    }
    console.log(
      JSON.stringify({
        apiEntries: results,
        count: results.length,
        allWorkerFlagsEnabled: true,
        noBusinessProcessorProvider: true,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
