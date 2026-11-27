import { serviceRuntimeContract } from "./service-runtime-contract.mjs";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { validateDeploymentBudget } from "./deployment-budget.mjs";
import { verifyRuntimeArtifact } from "../../backend/scripts/service-runtime-launcher.mjs";
import { assertUiPathHasNoLinks } from "./ui-release-store.mjs";
const sha = (value) => createHash("sha256").update(value).digest("hex");
/** Generates files only. No provision, network, process start, deployment or credential loading. */
export function prepareModularOperation({
  budget,
  artifacts,
  routeMap,
  manifest,
  dependencyProbes = {},
  imageProofs,
  runtimeConfiguration,
}) {
  const validated = validateDeploymentBudget(budget, manifest);
  if (
    routeMap?.activationApproved !== false ||
    routeMap?.schemaVersion !== 1 ||
    !Array.isArray(routeMap.residualCandidates)
  )
    throw Error("REVIEWED_ROUTE_MAP_REQUIRED");
  const ports = Object.fromEntries(budget.processes.map((row) => [row.service, row.internalPort]));
  const runtimeContracts = Object.fromEntries(
    budget.processes.map((row) => [
      row.service,
      serviceRuntimeContract(row.service, manifest, runtimeConfiguration, ports),
    ]),
  );
  const artifactsByService = {},
    schemas = new Set(),
    migrations = new Set(),
    locks = new Set();
  const services = {},
    secrets = {},
    volumes = {};
  for (const row of budget.processes) {
    const descriptor = manifest.services[row.service];
    const path = resolve(artifacts[row.service] ?? "");
    const artifact = verifyRuntimeArtifact(path);
    if (
      artifact.service !== row.service ||
      JSON.stringify(artifact.descriptor) !== JSON.stringify(descriptor)
    )
      throw Error("ARTIFACT_DESCRIPTOR_MISMATCH");
    const proof = imageProofs?.find((item) => item.service === row.service);
    if (
      !proof ||
      proof.imageId !== row.imageDigest ||
      proof.artifactManifestSha256 !== sha(readFileSync(resolve(path, "artifact-manifest.json"))) ||
      proof.verification?.service !== row.service ||
      proof.verification?.databaseConnected !== false ||
      !proof.nativeSmoke?.prismaEngine ||
      !(proof.nativeSmoke?.ffmpegBytes > 100)
    )
      throw Error("MATCHING_IMAGE_VERIFICATION_REQUIRED");
    schemas.add(artifact.schemaSha256);
    migrations.add(artifact.migrationSetFingerprint);
    locks.add(artifact.dependencyProvenance.lockSha256);
    const secretMap = {
      DATABASE_URL: row.databaseCredentialRef,
      TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL: row.controlCredentialRef,
      TRIXUS_METRICS_TOKEN: `${row.service}-metrics`,
    };
    if (descriptor.kind !== "application-context")
      secretMap.TRIXUS_JWT_PUBLIC_KEY_RING = `${row.service}-jwt-public-ring`;
    if (row.service === "identity") {
      secretMap.TRIXUS_JWT_PRIVATE_KEY = "identity-jwt-private";
      secretMap.TRIXUS_REFRESH_KEY_RING = "identity-refresh-ring";
    }
    if (
      [
        "chat",
        "campaigns",
        "chat-outbound",
        "campaigns-processor",
        "chat-schedules",
        "tasks-processor",
        "realtime",
      ].includes(row.service)
    )
      secretMap.REDIS_URL = `${row.service}-redis`;
    Object.assign(secretMap, runtimeContracts[row.service].secretRefs);
    const secretNames = Object.values(secretMap).map((value) => value.split("/").at(-1));
    for (const name of secretNames) secrets[name] = { external: true };
    const environment = {
      NODE_ENV: "production",
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
      TRIXUS_AUTH_TOKEN_ROLE: descriptor.tokenRole ?? "verifier",
      ...(row.service === "identity"
        ? {
            TRIXUS_JWT_ACTIVE_KID: "${REVIEWED_JWT_ACTIVE_KID:?Reviewed signing key id required}",
            TRIXUS_REFRESH_ACTIVE_KID:
              "${REVIEWED_REFRESH_ACTIVE_KID:?Reviewed refresh key id required}",
          }
        : {}),
      TRIXUS_SERVICE_NAME: row.service,
      TRIXUS_SERVICE_HOST: "0.0.0.0",
      TRIXUS_DATABASE_POOL_MAX: String(row.databasePoolMax),
      TRIXUS_PROCESSOR_OWNER_ID: row.service,
      TRIXUS_PROCESSOR_VERSION: row.imageDigest,
      TRIXUS_PROCESSOR_EPOCH:
        "${REVIEWED_" +
        row.service.replaceAll("-", "_").toUpperCase() +
        "_EPOCH:?Ownership receipt and epoch required}",
      TRIXUS_SECRET_FILES: JSON.stringify(secretMap),
      TRIXUS_TECHNICAL_METRICS_ENABLED: "true",
    };
    Object.assign(environment, runtimeContracts[row.service].environment);
    if (descriptor.portEnvironment)
      environment[descriptor.portEnvironment] = String(row.internalPort);
    if (dependencyProbes[row.service])
      environment.TRIXUS_READINESS_PROBES = JSON.stringify(dependencyProbes[row.service]);
    const mounted = [];
    if (
      [
        "control",
        "chat",
        "chat-outbound",
        "chat-maintenance",
        "evolution-ingress",
        "campaigns",
        "campaigns-processor",
        "chat-schedules",
        "tickets",
        "tickets-processor",
        "tasks-processor",
      ].includes(row.service)
    ) {
      volumes["trixus-message-files"] = {};
      mounted.push("trixus-message-files:/var/lib/trixus/messages");
      environment.TRIXUS_MESSAGE_STORAGE_LOCAL_PATH = "/var/lib/trixus/messages";
    }
    if (["control", "tickets", "tickets-processor"].includes(row.service)) {
      volumes["trixus-ticket-files"] = {};
      mounted.push("trixus-ticket-files:/var/lib/trixus/tickets");
      environment.TRIXUS_STORAGE_LOCAL_PATH = "/var/lib/trixus/tickets";
    }
    services[row.service] = {
      image: row.imageDigest,
      profiles: ["prepared-not-authorized"],
      pull_policy: "never",
      restart: "no",
      init: false,
      user: "10001:10001",
      read_only: true,
      cap_drop: ["ALL"],
      security_opt: ["no-new-privileges:true"],
      networks: ["trixus-backend-internal"],
      cpus: row.cpuMillis / 1000,
      mem_limit: row.memoryMiB + "m",
      pids_limit: 128,
      stop_signal: "SIGTERM",
      stop_grace_period: "90s",
      tmpfs: ["/tmp:rw,nosuid,nodev,noexec,size=64m,uid=10001,gid=10001"],
      environment,
      secrets: secretNames,
      volumes: mounted,
      ...(descriptor.kind === "application-context"
        ? {}
        : {
            expose: [String(row.internalPort)],
            healthcheck: {
              test: [
                "CMD",
                "/usr/bin/node",
                "-e",
                `fetch('http://127.0.0.1:${row.internalPort}/api/health/ready',{signal:AbortSignal.timeout(2500)}).then(r=>{if(r.status!==200)process.exit(1)}).catch(()=>process.exit(1))`,
              ],
              interval: "15s",
              timeout: "3s",
              retries: 3,
              start_period: "20s",
            },
          }),
    };
    artifactsByService[row.service] = {
      imageDigest: row.imageDigest,
      manifestSha256: sha(readFileSync(resolve(path, "artifact-manifest.json"))),
      schemaSha256: artifact.schemaSha256,
      migrationSetFingerprint: artifact.migrationSetFingerprint,
      databaseProfile: descriptor.databaseProfile,
      lanes: [...(descriptor.processorLanes ?? []), ...(descriptor.ownershipLanes ?? [])],
      tokenRole: descriptor.tokenRole,
    };
  }
  if (schemas.size !== 1 || migrations.size !== 1 || locks.size !== 1)
    throw Error("INCOMPATIBLE_RELEASE_SET");
  for (const route of routeMap.routes)
    if (
      !manifest.services[route.service] ||
      manifest.services[route.service].processorLanes?.length
    )
      throw Error("UNREVIEWED_HTTP_OWNER");
  const proxy = {
    schemaVersion: 1,
    activationApproved: false,
    upstreamTimeoutMs: 120000,
    drainTimeoutMs: 10000,
    realtimeService: "realtime",
    backends: Object.fromEntries(
      budget.processes
        .filter((row) => manifest.services[row.service].kind !== "application-context")
        .map((row) => [row.service, `http://${row.service}:${row.internalPort}`]),
    ),
    routes: routeMap.routes,
    routeInventorySha256: sha(JSON.stringify(routeMap)),
    residualRouting: "blocked pending registered-route review; no wildcard fallback",
  };
  const compatibility = {
    schemaVersion: 1,
    activationApproved: false,
    services: artifactsByService,
    runtimeContracts,
    runtimeContractSha256: sha(JSON.stringify(runtimeContracts)),
    schemaSha256: [...schemas][0],
    migrationSetFingerprint: [...migrations][0],
    lockSha256: [...locks][0],
    migration: {
      owner: "single-release-executor",
      lockImplementation: "backend/scripts/migration-executor-lock.mjs",
      entry: "backend/scripts/migrate-deploy-safe.mjs",
      execution: "external reviewed executor only; no application startup migration",
    },
    promotion: {
      buildOnce: true,
      requireIdenticalImageAndUiHashes: true,
      environmentConfiguration: "versioned public allowlist and private per-process secret files",
      deployAutomatically: false,
    },
    activationBlockers: [
      "Generated runtime configuration requires real dependency/secret resolution, worker admission, infrastructure, migration executor and ownership receipts before activation",
      "Residual route declarations have not all been registered/audited for a complete monolith replacement",
      "Declared capacity is planning input; not measured capacity of VPS",
    ],
    residualDeclarationCandidates: routeMap.residualCandidates.length,
  };
  compatibility.releaseId = sha(JSON.stringify(compatibility));
  return {
    budget: validated,
    compatibility,
    compose: {
      name: "trixus-prepared-local",
      services,
      networks: { "trixus-backend-internal": { internal: true } },
      secrets,
      volumes,
    },
    proxy,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [inputFile, output] = process.argv.slice(2);
  if (!inputFile || !output) throw Error("Explicit local input and new output required");
  const destination = resolve(output);
  assertUiPathHasNoLinks(destination);
  if (existsSync(destination) || !destination.includes("/.task-backups/"))
    throw Error("NEW_LOCAL_REHEARSAL_OUTPUT_REQUIRED");
  const input = JSON.parse(readFileSync(inputFile, "utf8"));
  const result = prepareModularOperation(input);
  mkdirSync(destination, { recursive: true });
  for (const [name, value] of Object.entries(result))
    writeFileSync(resolve(destination, name + ".json"), JSON.stringify(value, null, 2) + "\n");
  console.log(
    JSON.stringify({
      releaseId: result.compatibility.releaseId,
      activationApproved: false,
      filesGenerated: 4,
    }),
  );
}
