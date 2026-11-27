import { TasksApiModule } from "./tasks.module";
import { startOwnedServiceApplication } from "./owned-http-application";
if (require.main === module)
  void startOwnedServiceApplication(
    "tasks",
    TasksApiModule,
    Number(process.env.TRIXUS_TASKS_PORT ?? 0),
    "verifier",
    { bodyLimit: "100mb", urlencoded: true },
  )
    .then(async (app) =>
      process.stdout.write(JSON.stringify({ service: "tasks", url: await app.getUrl() }) + "\n"),
    )
    .catch(() => {
      process.stderr.write("Service could not start.\n");
      process.exitCode = 1;
    });
