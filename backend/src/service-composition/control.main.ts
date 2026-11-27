import { ControlModule } from "../control/control.module";
import { startOwnedServiceApplication } from "./owned-http-application";

if (require.main === module) {
  void startOwnedServiceApplication(
    "control",
    ControlModule,
    Number(process.env.TRIXUS_CONTROL_PORT ?? 0),
    "verifier",
  )
    .then(async (app) =>
      process.stdout.write(`${JSON.stringify({ service: "control", url: await app.getUrl() })}\n`),
    )
    .catch(() => {
      process.stderr.write("Control service could not start.\n");
      process.exitCode = 1;
    });
}
