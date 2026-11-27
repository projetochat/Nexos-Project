/** Offline planning only. This never provisions credentials, starts a process or authorizes traffic. */
export function validateModularBudget(plan, manifest) {
  const integer = (value, label, zero = false) => {
    if (!Number.isSafeInteger(value) || value < (zero ? 0 : 1))
      throw new Error(`${label}: explicit safe integer required.`);
    return value;
  };
  const sum = (a, b) => integer(a + b, "Budget arithmetic", true);
  const mul = (a, b) => integer(a * b, "Budget arithmetic", true);
  const exact = (actual, expected, label) => {
    if (
      !Array.isArray(actual) ||
      actual.length !== new Set(actual).size ||
      [...actual].sort().join("\0") !== [...expected].sort().join("\0")
    )
      throw new Error(`${label}: must match reviewed descriptor exactly.`);
  };
  if (plan?.schemaVersion !== 2 || manifest?.schemaVersion !== 1)
    throw new Error("Unsupported modular budget contract.");
  if (plan.scope !== "entire-installation")
    throw new Error("Budget must cover the entire installation, including existing processes.");
  const capacity = plan.capacity ?? {};
  for (const field of [
    "postgresConnections",
    "reservedConnections",
    "migrationConnections",
    "cpuMillis",
    "memoryMiB",
  ])
    integer(capacity[field], field);
  integer(capacity.otherDatabaseConnections, "otherDatabaseConnections", true);
  let connections = sum(
    sum(capacity.reservedConnections, capacity.migrationConnections),
    capacity.otherDatabaseConnections,
  );
  let cpu = 0,
    memory = 0,
    business = 0,
    control = 0;
  const identities = new Set(),
    ports = new Set(),
    lanes = new Set(),
    credentials = new Set(),
    services = new Set();
  const identity = (id) => {
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(id ?? "") || identities.has(id))
      throw new Error("Unique process identity required.");
    identities.add(id);
  };
  const resources = (row, count) => {
    cpu = sum(cpu, mul(count, integer(row.cpuMillis, "Process CPU")));
    memory = sum(memory, mul(count, integer(row.memoryMiB, "Process memory")));
  };
  if (!Array.isArray(plan.processes) || !plan.processes.length)
    throw new Error("Explicit service processes required.");
  const processes = plan.processes.map((row) => {
    identity(row.id);
    const descriptor =
      Object.hasOwn(manifest.services ?? {}, row.service) && manifest.services[row.service];
    if (!descriptor) throw new Error("Unknown service composition.");
    if (services.has(row.service))
      throw new Error(
        "Service version overlap forbidden until writer handover is independently proved.",
      );
    services.add(row.service);
    if (!/^sha256:[a-f0-9]{64}$/.test(row.imageDigest ?? ""))
      throw new Error("Immutable image digest required.");
    const count = sum(integer(row.replicas, "Replicas"), integer(row.surgeReplicas, "Surge", true));
    if (count !== 1 && !descriptor.processorLanes?.length && !descriptor.ownershipLanes?.length)
      throw new Error("HTTP writer overlap/surge forbidden without a reviewed ownership protocol.");
    const owned = [...(descriptor.processorLanes ?? []), ...(descriptor.ownershipLanes ?? [])];
    exact(row.processorLanes, descriptor.processorLanes ?? [], "Processor lanes");
    exact(row.ownershipLanes, descriptor.ownershipLanes ?? [], "Ownership lanes");
    // Admission is exclusive, not a load balancing lease. Overlap still consumes resources,
    // but is forbidden until a different protocol is implemented and independently proved.
    for (const lane of owned) {
      if (lanes.has(lane) || count !== 1)
        throw new Error("Exclusive owner overlap/surge forbidden.");
      lanes.add(lane);
    }
    if (new Set(owned).size !== owned.length) throw new Error("Duplicate descriptor lane.");
    integer(row.controlPoolMax, "Control pool", true);
    if (row.controlPoolMax !== (owned.length ? 1 : 0))
      throw new Error(
        "Control pool must match the separate ownership client (one per owned process).",
      );
    for (const [field, required] of [
      ["databaseCredentialRef", true],
      ["controlCredentialRef", owned.length > 0],
    ]) {
      const ref = row[field];
      if (!required && ref === undefined) continue;
      if (!required || !/^[a-z][a-z0-9-]{1,95}$/.test(ref ?? "") || credentials.has(ref))
        throw new Error(
          "Distinct credential references required per process and client; no secrets accepted.",
        );
      credentials.add(ref);
    }
    if (descriptor.kind === "application-context") {
      if (row.internalPort !== undefined) throw new Error("Context worker has no HTTP port.");
    } else {
      const port = integer(row.internalPort, "Internal HTTP port");
      if (port > 65535 || ports.has(port)) throw new Error("Invalid/colliding HTTP port.");
      ports.add(port);
    }
    const businessCount = mul(count, integer(row.databasePoolMax, "Business pool"));
    if (
      row.configuredBusinessPoolMax !== row.databasePoolMax ||
      row.configuredControlPoolMax !== row.controlPoolMax
    )
      throw new Error("Budget pools must match explicit runtime connection limits.");
    const controlCount = mul(count, row.controlPoolMax);
    business = sum(business, businessCount);
    control = sum(control, controlCount);
    connections = sum(connections, sum(businessCount, controlCount));
    resources(row, count);
    return {
      id: row.id,
      service: row.service,
      simultaneous: count,
      businessConnections: businessCount,
      controlConnections: controlCount,
      connections: sum(businessCount, controlCount),
      lanes: owned,
    };
  });
  exact([...services], Object.keys(manifest.services), "Full service coverage");
  if (!Array.isArray(plan.infrastructure))
    throw new Error("Explicit infrastructure budgets required.");
  const kinds = new Set();
  for (const row of plan.infrastructure) {
    identity(row.id);
    if (
      !["postgres", "redis", "scanner", "proxy", "shell", "migration", "other"].includes(row.kind)
    )
      throw new Error("Explicit reviewed infrastructure kind required.");
    kinds.add(row.kind);
    resources(
      row,
      sum(
        integer(row.replicas, "Infrastructure replicas", row.kind === "other"),
        integer(row.surgeReplicas, "Infrastructure surge", true),
      ),
    );
  }
  exact(
    [...kinds],
    ["postgres", "redis", "scanner", "proxy", "shell", "migration", "other"],
    "Infrastructure coverage",
  );
  if (connections > capacity.postgresConnections)
    throw new Error("PostgreSQL connection budget exceeded.");
  if (cpu > capacity.cpuMillis) throw new Error("CPU planning budget exceeded.");
  if (memory > capacity.memoryMiB) throw new Error("Memory planning budget exceeded.");
  return {
    schemaVersion: 2,
    planningValid: true,
    activationApproved: false,
    capacityMeasured: false,
    totals: {
      connections,
      businessConnections: business,
      controlConnections: control,
      reservedConnections: capacity.reservedConnections,
      migrationConnections: capacity.migrationConnections,
      otherDatabaseConnections: capacity.otherDatabaseConnections,
      cpuMillis: cpu,
      memoryMiB: memory,
    },
    processes,
  };
}
