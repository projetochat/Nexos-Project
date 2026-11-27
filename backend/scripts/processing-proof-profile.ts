import { randomBytes } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { processingProfileStatements } from "../../scripts/architecture/processing-db-profiles.mjs";
import { identityProfileStatements } from "../../scripts/architecture/identity-db-profile.mjs";
import { controlAdminProfileStatements } from "../../scripts/architecture/control-admin-db-profile.mjs";
import { directoryCompleteProfileStatements } from "../../scripts/architecture/directory-complete-db-profile.mjs";
import { subscriptionsProfileStatements } from "../../scripts/architecture/subscriptions-db-profile.mjs";
import { ticketsProfileStatements } from "../../scripts/architecture/tickets-db-profile.mjs";
/** Synthetic restricted credential for an already marker-verified disposable proof. */
export async function processingProofDatabase(db: PrismaClient, service: string) {
  if (process.env.NODE_ENV !== "test" || process.env.TRIXUS_ARCHITECTURE_DISPOSABLE !== "true")
    throw Error("DISPOSABLE_PROFILE_REQUIRED");
  const [marker] = await db.$queryRaw<
    Array<{ marker: string }>
  >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
  if (!marker.marker || marker.marker !== process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN)
    throw Error("DISPOSABLE_PROFILE_MARKER_REQUIRED");
  const target = new URL(process.env.DATABASE_URL!);
  if (target.hostname !== "127.0.0.1" || target.pathname !== "/trixus_test_architecture")
    throw Error("DISPOSABLE_PROFILE_TARGET_REQUIRED");
  const role =
      "trixus_" +
      ((
        {
          identity: "identity_runtime",
          control: "control_admin_runtime",
          directory: "directory_complete",
        } as Record<string, string>
      )[service] ?? service.replaceAll("-", "_")) +
      "_proof_" +
      randomBytes(4).toString("hex"),
    password = randomBytes(24).toString("hex");
  await db.$executeRawUnsafe(
    `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
  );
  await db.$executeRawUnsafe("REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC");
  await db.$transaction(async (tx) => {
    const input = { role, database: "trixus_test_architecture" };
    const statements =
      service === "identity"
        ? identityProfileStatements({ ...input, acknowledgeIdentityAuthority: true })
        : service === "control"
          ? controlAdminProfileStatements({ ...input, acknowledgeControlAuthority: true })
          : service === "directory"
            ? directoryCompleteProfileStatements({ ...input, acknowledgeDirectoryAuthority: true })
            : service === "subscriptions"
              ? subscriptionsProfileStatements({ ...input, acceptCustomerTimestampWrite: true })
              : service === "tickets"
                ? ticketsProfileStatements({ ...input, acknowledgeTicketsAuthority: true })
                : processingProfileStatements({
                    role,
                    database: "trixus_test_architecture",
                    service,
                    acknowledgeProcessingAuthority: true,
                  });
    for (const sql of statements) await tx.$executeRawUnsafe(sql);
  });
  target.username = role;
  target.password = password;
  return target.toString();
}
