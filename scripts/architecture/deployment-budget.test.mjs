import test from "node:test";
import assert from "node:assert/strict";
import { validateDeploymentBudget } from "./deployment-budget.mjs";

const manifest = {
  schemaVersion: 1,
  services: {
    identity: {},
    directory: {},
    "identity-maintenance": { kind: "application-context", consumerDomains: ["sessions-cleanup"] },
  },
};
const processPlan = (id, service = "identity") => ({
  id,
  service,
  imageDigest: "sha256:" + "a".repeat(64),
  replicas: 1,
  surgeReplicas: 1,
  databasePoolMax: 5,
  cpuMillis: 100,
  memoryMiB: 128,
  consumers: [],
  hostPort: 18001,
});
const plan = () => ({
  schemaVersion: 1,
  capacity: {
    postgresConnections: 30,
    reservedConnections: 5,
    otherDatabaseConnections: 0,
    cpuMillis: 1000,
    memoryMiB: 1024,
  },
  processes: [processPlan("identity-new"), { ...processPlan("identity-old"), hostPort: 18002 }],
});

test("counts both versions and surge plus reserve without authorizing activation", () => {
  const result = validateDeploymentBudget(plan(), manifest);
  assert.deepEqual(result.totals, {
    connections: 25,
    reservedConnections: 5,
    otherDatabaseConnections: 0,
    cpuMillis: 400,
    memoryMiB: 512,
  });
  assert.equal(result.activationApproved, false);
  assert.equal(result.capacityMeasured, false);
});
test("rejects shared database exhaustion including reserve", () => {
  const input = plan();
  input.capacity.postgresConnections = 24;
  assert.throws(() => validateDeploymentBudget(input, manifest), /connection budget/);
});
test("includes existing PostgreSQL consumers outside the new service set", () => {
  const input = plan();
  input.capacity.otherDatabaseConnections = 6;
  assert.throws(() => validateDeploymentBudget(input, manifest), /connection budget/);
  delete input.capacity.otherDatabaseConnections;
  assert.throws(() => validateDeploymentBudget(input, manifest), /existing PostgreSQL/);
});
test("rejects missing pools, mutable images, port collisions and unknown services", () => {
  for (const patch of [
    { databasePoolMax: undefined },
    { imageDigest: "latest" },
    { service: "unknown" },
    { hostPort: 18002 },
  ]) {
    const input = plan();
    Object.assign(input.processes[0], patch);
    assert.throws(() => validateDeploymentBudget(input, manifest));
  }
});
test("rejects CPU, memory and arithmetic overflow", () => {
  for (const patch of [
    { cpuMillis: 600 },
    { memoryMiB: 1000 },
    { replicas: Number.MAX_SAFE_INTEGER },
  ]) {
    const input = plan();
    Object.assign(input.processes[0], patch);
    assert.throws(() => validateDeploymentBudget(input, manifest));
  }
});
test("passive APIs cannot silently take consumers", () => {
  const input = plan();
  input.processes[0].consumers = ["sessions-cleanup"];
  assert.throws(() => validateDeploymentBudget(input, manifest), /Passive HTTP/);
});
test("rejects old/new worker overlap and worker surge without a proven lease", () => {
  const input = plan();
  const worker = {
    ...processPlan("worker-a", "identity-maintenance"),
    surgeReplicas: 0,
    consumers: ["sessions-cleanup"],
  };
  delete worker.hostPort;
  input.processes = [worker];
  assert.equal(validateDeploymentBudget(input, manifest).planningValid, true);
  input.processes.push({ ...worker, id: "worker-b" });
  assert.throws(() => validateDeploymentBudget(input, manifest), /Consumer overlap/);
  input.processes = [{ ...worker, surgeReplicas: 1 }];
  assert.throws(() => validateDeploymentBudget(input, manifest), /Consumer overlap/);
});
