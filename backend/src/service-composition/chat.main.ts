import { ChatApiModule } from "./chat.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
// The prepared single writer also owns request-scoped QR renewal and enrichment.
// This preserves the local QR fallback without allowing two API writers to overlap.
if (require.main === module)
  void startOwnedProcessor(["chat.request-work"], (admission) =>
    startServiceApplication(
      ChatApiModule,
      Number(process.env.TRIXUS_CHAT_PORT ?? 3120),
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
      process.stdout.write(JSON.stringify({ service: "chat", url: await app.getUrl() }) + "\n"),
    )
    .catch(() => {
      process.stderr.write("Chat owner could not start.\n");
      process.exitCode = 1;
    });
