import { Module } from "@nestjs/common";
import { DirectoryEventsModule } from "./directory-events.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedDirectoryEventsModule(gate: () => boolean) {
  @Module({ imports: [DirectoryEventsModule.register(gate)] })
  class AdmittedDirectoryEventsModule {}
  return AdmittedDirectoryEventsModule;
}
if (require.main === module)
  void startOwnedProcessor(["directory.events"], (admission) =>
    startServiceApplication(
      admittedDirectoryEventsModule(() => admission.canStartWork()),
      Number(process.env.TRIXUS_DIRECTORY_EVENTS_PORT ?? 0),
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
        JSON.stringify({ service: "directory-events", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
