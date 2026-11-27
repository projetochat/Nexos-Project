import { IdentityModule } from "./identity.module";
import { startOwnedServiceApplication } from "./owned-http-application";

if (require.main === module) {
  void startOwnedServiceApplication(
    "identity",
    IdentityModule,
    Number(process.env.TRIXUS_IDENTITY_PORT ?? 0),
    "issuer",
  )
    .then(async (app) =>
      process.stdout.write(`${JSON.stringify({ service: "identity", url: await app.getUrl() })}\n`),
    )
    .catch(() => {
      process.stderr.write("Identity service could not start.\n");
      process.exitCode = 1;
    });
}
