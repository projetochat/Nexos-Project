import "reflect-metadata";
import { startOwnedProcessor } from "../processing/start-owned-processor";
import { NestFactory } from "@nestjs/core";
import { IdentityMaintenanceModule } from "./identity-maintenance.module";
import type { IdentityCleanupAdmission } from "../auth/identity-session-cleanup.worker";

export async function startIdentityMaintenance(
  managed = false,
  admission?: IdentityCleanupAdmission,
) {
  if (process.env.TRIXUS_SESSION_CLEANUP_OWNER !== "identity-worker")
    throw new Error("Explicit identity maintenance ownership is required.");
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["postgres:", "postgresql:"].includes(url.protocol))
    throw new Error("Explicit PostgreSQL database is required.");
  const app = await NestFactory.createApplicationContext(
    IdentityMaintenanceModule.register(admission),
  );
  if (!managed) app.enableShutdownHooks();
  return app;
}
if (require.main === module)
  void startOwnedProcessor(["identity.session-cleanup"], (admission) =>
    startIdentityMaintenance(true, () => admission.canStartWork()),
  )
    .then(() =>
      process.stdout.write(JSON.stringify({ service: "identity-maintenance", ready: true }) + "\n"),
    )
    .catch(() => {
      process.stderr.write("Identity maintenance could not start.\n");
      process.exitCode = 1;
    });
