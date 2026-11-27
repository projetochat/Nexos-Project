import { DirectoryModule } from "./directory.module";
import { startOwnedServiceApplication } from "./owned-http-application";

if (require.main === module) {
  void startOwnedServiceApplication(
    "directory",
    DirectoryModule,
    Number(process.env.TRIXUS_DIRECTORY_PORT ?? 0),
    "verifier",
  )
    .then(async (app) =>
      process.stdout.write(
        `${JSON.stringify({ service: "directory", url: await app.getUrl() })}\n`,
      ),
    )
    .catch(() => {
      process.stderr.write("Directory service could not start.\n");
      process.exitCode = 1;
    });
}
