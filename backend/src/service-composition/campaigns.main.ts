import { CampaignsApiModule } from "./campaigns.module";
import { startOwnedServiceApplication } from "./owned-http-application";
if (require.main === module)
  void startOwnedServiceApplication(
    "campaigns",
    CampaignsApiModule,
    Number(process.env.TRIXUS_CAMPAIGNS_PORT ?? 3121),
    "verifier",
    { bodyLimit: "100mb", urlencoded: true },
  )
    .then(async (app) =>
      process.stdout.write(
        JSON.stringify({ service: "campaigns", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Prepared service could not start.\n");
      process.exitCode = 1;
    });
