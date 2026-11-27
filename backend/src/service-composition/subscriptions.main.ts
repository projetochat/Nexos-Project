import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { startOwnedServiceApplication } from "./owned-http-application";

if (require.main === module) {
  void startOwnedServiceApplication(
    "subscriptions",
    SubscriptionsModule,
    Number(process.env.TRIXUS_SUBSCRIPTIONS_PORT ?? 0),
    "verifier",
  )
    .then(async (app) =>
      process.stdout.write(
        `${JSON.stringify({ service: "subscriptions", url: await app.getUrl() })}\n`,
      ),
    )
    .catch(() => {
      process.stderr.write("Subscriptions service could not start.\n");
      process.exitCode = 1;
    });
}
