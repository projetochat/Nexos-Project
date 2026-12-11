import { Module } from "@nestjs/common";
import type { OutboundAdmission } from "../messaging/messaging-outbound.worker";
import { ChatOutboundModule } from "./chat-outbound.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedChatOutboundModule(admission: OutboundAdmission) {
  @Module({ imports: [ChatOutboundModule.register(admission)] })
  class AdmittedChatOutboundModule {}
  return AdmittedChatOutboundModule;
}
if (require.main === module)
  void startOwnedProcessor(["messaging.outbound", "messaging.outbox"], (admission) =>
    startServiceApplication(
      admittedChatOutboundModule(admission),
      Number(process.env.TRIXUS_CHAT_OUTBOUND_PORT ?? 0),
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
        JSON.stringify({ service: "chat-outbound", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
