import { Module } from "@nestjs/common";
import { ChatInactivityModule } from "./chat-inactivity.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedChatInactivityModule(gate: () => boolean) {
  @Module({ imports: [ChatInactivityModule.register(gate)] })
  class AdmittedChatInactivityModule {}
  return AdmittedChatInactivityModule;
}
if (require.main === module)
  void startOwnedProcessor(["chat.inactivity"], (admission) =>
    startServiceApplication(
      admittedChatInactivityModule(() => admission.canStartWork()),
      Number(process.env.TRIXUS_CHAT_INACTIVITY_PORT ?? 0),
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
        JSON.stringify({ service: "chat-inactivity", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
