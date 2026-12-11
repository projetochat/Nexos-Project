import type { Type } from "@nestjs/common";
import { startOwnedProcessor } from "../processing/start-owned-processor";
import { startServiceApplication, type ServiceHttpOptions } from "./http-application";

/** Prepared API admission. Old credentials must be retired/drained before first cutover. */
export async function startOwnedServiceApplication(
  service: string,
  domainModule: Type<unknown>,
  port: number,
  tokenRole: "issuer" | "verifier" = "verifier",
  options: ServiceHttpOptions = {},
) {
  if (
    ![
      "identity",
      "control",
      "directory",
      "telemetry",
      "subscriptions",
      "tickets",
      "campaigns",
      "evolution-ingress",
      "realtime",
      "tasks",
      "login-metrics-collector",
    ].includes(service)
  )
    throw Error("UNREVIEWED_HTTP_WRITE_OWNER");
  if (tokenRole !== (service === "identity" ? "issuer" : "verifier"))
    throw Error("HTTP_OWNER_TOKEN_ROLE_MISMATCH");
  if (process.env.TRIXUS_SERVICE_NAME && process.env.TRIXUS_SERVICE_NAME !== service)
    throw Error("HTTP_OWNER_SERVICE_NAME_MISMATCH");
  process.env.TRIXUS_SERVICE_NAME = service;
  const owned = await startOwnedProcessor([`${service}.request-work`], (admission) =>
    startServiceApplication(domainModule, port, tokenRole, {
      ...options,
      managedShutdown: true,
      ownershipAdmission: () => admission.canStartWork(),
    }),
  );
  return owned.app;
}
