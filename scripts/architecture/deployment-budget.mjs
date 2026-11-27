import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { validateModularBudget } from "./modular-budget.mjs";

const positive = (value, label, allowZero = false) => {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1))
    throw new Error(`${label}: expected explicit integer budget.`);
  return value;
};
const add = (a, b) => {
  if (!Number.isSafeInteger(a + b)) throw new Error("Budget overflow.");
  return a + b;
};
const multiply = (a, b) => {
  if (!Number.isSafeInteger(a * b)) throw new Error("Budget overflow.");
  return a * b;
};

/** Pure planning check. Reads no environment, starts no process and grants no activation. */
export function validateDeploymentBudget(plan, manifest) {
  if (plan?.schemaVersion === 2) return validateModularBudget(plan, manifest);
  if (plan?.schemaVersion !== 1 || manifest?.schemaVersion !== 1)
    throw new Error("Unsupported planning contract.");
  const capacity = plan.capacity;
  if (!capacity) throw new Error("Explicit capacity required; never infer host capacity.");
  const max = positive(capacity.postgresConnections, "PostgreSQL capacity");
  const reserve = positive(capacity.reservedConnections, "Administrative/migration reserve");
  const other = positive(
    capacity.otherDatabaseConnections,
    "Other existing PostgreSQL processes",
    true,
  );
  const cpu = positive(capacity.cpuMillis, "CPU capacity");
  const memory = positive(capacity.memoryMiB, "Memory capacity");
  if (reserve >= max) throw new Error("Connection reserve exhausts capacity.");
  if (!Array.isArray(plan.processes) || !plan.processes.length)
    throw new Error("Explicit processes required.");
  const ids = new Set();
  const ports = new Set();
  const writers = new Set();
  let connections = add(reserve, other),
    cpuTotal = 0,
    memoryTotal = 0;
  const processes = plan.processes.map((process) => {
    const descriptor = manifest.services?.[process.service];
    if (!descriptor || !Object.hasOwn(manifest.services, process.service))
      throw new Error("Unknown service composition.");
    if (descriptor.processorLanes?.length || descriptor.ownershipLanes?.length)
      throw new Error(
        "Owned service requires budget schemaVersion 2, including control pools and lanes.",
      );
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(process.id ?? "") || ids.has(process.id))
      throw new Error("Process identity missing or repeated.");
    ids.add(process.id);
    if (!/^sha256:[a-f0-9]{64}$/.test(process.imageDigest ?? ""))
      throw new Error("Immutable image digest required for every version.");
    const replicas = positive(process.replicas, "Replicas");
    const surge = positive(process.surgeReplicas, "Surge replicas", true);
    const simultaneous = add(replicas, surge);
    const pool = positive(process.databasePoolMax, "Explicit process pool");
    const requestedCpu = positive(process.cpuMillis, "Process CPU");
    const requestedMemory = positive(process.memoryMiB, "Process memory");
    if (
      !Array.isArray(process.consumers) ||
      process.consumers.some((v) => typeof v !== "string" || !/^[a-z][a-z0-9-]{1,63}$/.test(v))
    )
      throw new Error("Explicit consumer domains required.");
    if (descriptor.kind !== "application-context" && process.consumers.length)
      throw new Error("Passive HTTP API cannot own consumers.");
    if (
      descriptor.kind === "application-context" &&
      (!Array.isArray(descriptor.consumerDomains) ||
        !process.consumers.length ||
        descriptor.consumerDomains.some((domain) => !process.consumers.includes(domain)))
    )
      throw new Error("Worker consumer domains must be explicitly declared, not omitted.");
    for (const consumer of process.consumers) {
      if (!descriptor.consumerDomains?.includes(consumer))
        throw new Error("Consumer domain not declared by the reviewed service descriptor.");
      if (writers.has(consumer) || simultaneous !== 1)
        throw new Error("Consumer overlap requires a separately proven ownership protocol.");
      writers.add(consumer);
    }
    if (descriptor.kind === "application-context") {
      if (process.hostPort !== undefined) throw new Error("Worker must not expose an HTTP port.");
    } else {
      const port = positive(process.hostPort, "Explicit API host port");
      if (port > 65535 || ports.has(port)) throw new Error("API port collision or invalid port.");
      ports.add(port);
    }
    const count = multiply(simultaneous, pool);
    connections = add(connections, count);
    cpuTotal = add(cpuTotal, multiply(simultaneous, requestedCpu));
    memoryTotal = add(memoryTotal, multiply(simultaneous, requestedMemory));
    return { id: process.id, service: process.service, simultaneous, connections: count };
  });
  if (connections > max) throw new Error("PostgreSQL connection budget exceeded.");
  if (cpuTotal > cpu) throw new Error("CPU planning budget exceeded.");
  if (memoryTotal > memory) throw new Error("Memory planning budget exceeded.");
  return {
    planningValid: true,
    activationApproved: false,
    capacityMeasured: false,
    totals: {
      connections,
      reservedConnections: reserve,
      otherDatabaseConnections: other,
      cpuMillis: cpuTotal,
      memoryMiB: memoryTotal,
    },
    processes,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4)
    throw new Error("Usage: deployment-budget.mjs plan.json services.manifest.json");
  const plan = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const manifest = JSON.parse(readFileSync(process.argv[3], "utf8"));
  process.stdout.write(JSON.stringify(validateDeploymentBudget(plan, manifest), null, 2) + "\n");
}
