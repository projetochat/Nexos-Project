import { Module } from "@nestjs/common";
import { ChatMaintenanceModule } from "./chat-maintenance.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedChatMaintenanceModule(gate: () => boolean) {
  @Module({ imports: [ChatMaintenanceModule.register(gate)] })
  class AdmittedChatMaintenanceModule {}
  return AdmittedChatMaintenanceModule;
}
if (require.main === module)
  void startOwnedProcessor(
    [
      "messaging.history",
      "messaging.replay",
      "messaging.media-cleanup",
      "messaging.pending-status",
    ],
    (admission) =>
      startServiceApplication(
        admittedChatMaintenanceModule(() => admission.canStartWork()),
        Number(process.env.TRIXUS_CHAT_MAINTENANCE_PORT ?? 0),
        "verifier",
        {
          bodyLimit: "100mb",
          urlencoded: true,
          managedShutdown: true,
          ownershipAdmission: () => admission.canStartWork(),
        },
      ),
  )
    .then(async ({ app }) =>
      process.stdout.write(
        JSON.stringify({ service: "chat-maintenance", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
