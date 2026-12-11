import { Module } from "@nestjs/common";
import { TasksProcessorModule } from "./tasks-processor.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedTasksProcessorModule(gate: () => boolean) {
  @Module({ imports: [TasksProcessorModule.register(gate)] })
  class AdmittedTasksProcessorModule {}
  return AdmittedTasksProcessorModule;
}
if (require.main === module)
  void startOwnedProcessor(["tasks.recurrence-delivery"], (admission) =>
    startServiceApplication(
      admittedTasksProcessorModule(() => admission.canStartWork()),
      Number(process.env.TRIXUS_TASKS_PROCESSOR_PORT ?? 0),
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
        JSON.stringify({ service: "tasks-processor", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
