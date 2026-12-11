import { Module } from "@nestjs/common";
import { ChatSchedulesModule } from "./chat-schedules.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedChatSchedulesModule(gate: () => boolean) {
  @Module({ imports: [ChatSchedulesModule.register(gate)] })
  class AdmittedChatSchedulesModule {}
  return AdmittedChatSchedulesModule;
}
if (require.main === module)
  void startOwnedProcessor(["schedule.messages"], (admission) =>
    startServiceApplication(
      admittedChatSchedulesModule(() => admission.canStartWork()),
      Number(process.env.TRIXUS_CHAT_SCHEDULES_PORT ?? 0),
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
        JSON.stringify({ service: "chat-schedules", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
