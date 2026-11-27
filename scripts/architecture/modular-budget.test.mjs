import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateDeploymentBudget } from "./deployment-budget.mjs";

const manifest = JSON.parse(
  readFileSync(new URL("../../backend/services.manifest.json", import.meta.url)),
);
const plan = () => ({
  schemaVersion: 2,
  scope: "entire-installation",
  capacity: {
    postgresConnections: 100,
    reservedConnections: 6,
    migrationConnections: 2,
    otherDatabaseConnections: 3,
    cpuMillis: 5000,
    memoryMiB: 10000,
  },
  infrastructure: ["postgres", "redis", "scanner", "proxy", "shell", "migration", "other"].map(
    (kind) => ({
      id: "synthetic-" + kind,
      kind,
      replicas: 1,
      surgeReplicas: 0,
      cpuMillis: 100,
      memoryMiB: 128,
    }),
  ),
  processes: Object.entries(manifest.services).map(([service, descriptor], index) => {
    const owned = [...(descriptor.processorLanes ?? []), ...(descriptor.ownershipLanes ?? [])];
    return {
      id: service,
      service,
      imageDigest: "sha256:" + "a".repeat(64),
      replicas: 1,
      surgeReplicas: 0,
      databasePoolMax: 2,
      controlPoolMax: owned.length ? 1 : 0,
      databaseCredentialRef: service + "-business",
      ...(owned.length ? { controlCredentialRef: service + "-ownership" } : {}),
      configuredBusinessPoolMax: 2,
      configuredControlPoolMax: owned.length ? 1 : 0,
      cpuMillis: 100,
      memoryMiB: 128,
      processorLanes: descriptor.processorLanes ?? [],
      ownershipLanes: descriptor.ownershipLanes ?? [],
      ...(descriptor.kind === "application-context" ? {} : { internalPort: 18000 + index }),
    };
  }),
});

test("counts actual 24 descriptors, 24 separate ownership pools and 32 exclusive admissions including Telemetry", () => {
  const result = validateDeploymentBudget(plan(), manifest);
  assert.equal(result.processes.length, 24);
  assert.equal(result.totals.businessConnections, 48);
  assert.equal(result.totals.controlConnections, 24);
  assert.equal(result.totals.connections, 83);
  assert.equal(result.processes.flatMap((p) => p.lanes).length, 32);
  assert.equal(result.totals.cpuMillis, 3100);
  assert.deepEqual(result.processes.find((row) => row.service === "telemetry")?.lanes, [
    "telemetry.request-work",
  ]);
  assert.equal(result.activationApproved, false);
  assert.equal(result.capacityMeasured, false);
});
test("HTTP workers cannot omit lanes/control pools or acquire surge/duplicate ownership", () => {
  for (const patch of [
    { processorLanes: [] },
    { controlPoolMax: 0 },
    { surgeReplicas: 1 },
    { processorLanes: ["unreviewed.work"] },
    { controlCredentialRef: undefined },
  ]) {
    const input = plan();
    Object.assign(
      input.processes.find((p) => p.service === "chat-outbound"),
      patch,
    );
    assert.throws(() => validateDeploymentBudget(input, manifest));
  }
  const input = plan();
  input.processes.push({
    ...input.processes.find((p) => p.service === "chat-outbound"),
    id: "old-outbound",
    internalPort: 19000,
  });
  assert.throws(() => validateDeploymentBudget(input, manifest), /overlap/);
});
test("rejects HTTP version overlap and counts infrastructure surge", () => {
  const input = plan();
  input.processes[0].surgeReplicas = 2;
  assert.throws(() => validateDeploymentBudget(input, manifest), /overlap/);
  input.processes[0].surgeReplicas = 0;
  input.infrastructure[0].surgeReplicas = 2;
  assert.equal(validateDeploymentBudget(input, manifest).totals.cpuMillis, 3300);
  input.capacity.cpuMillis = 3100;
  assert.throws(() => validateDeploymentBudget(input, manifest), /CPU/);
});
test("rejects implicit capacity, shared credentials, missing migration reserve and port collisions", () => {
  for (const mutate of [
    (p) => {
      delete p.capacity.migrationConnections;
    },
    (p) => {
      delete p.infrastructure;
    },
    (p) => {
      p.infrastructure = [];
    },
    (p) => {
      p.processes.pop();
    },
    (p) => {
      p.processes[0].configuredBusinessPoolMax = 3;
    },
    (p) => {
      p.scope = "selected-services-only";
    },
    (p) => {
      p.capacity.postgresConnections = 79;
    },
    (p) => {
      p.processes[1].databaseCredentialRef = p.processes[0].databaseCredentialRef;
    },
    (p) => {
      p.processes[1].internalPort = p.processes[0].internalPort;
    },
    (p) => {
      p.processes[0].databasePoolMax = Number.MAX_SAFE_INTEGER;
    },
    (p) => {
      p.processes[0].imageDigest = "latest";
    },
  ]) {
    const input = plan();
    mutate(input);
    assert.throws(() => validateDeploymentBudget(input, manifest));
  }
});
test("legacy budget refuses new owned descriptors rather than silently undercounting", () => {
  const input = plan();
  input.schemaVersion = 1;
  input.processes = [input.processes.find((p) => p.service === "chat-outbound")];
  assert.throws(() => validateDeploymentBudget(input, manifest), /schemaVersion 2/);
});
