/** Selects declarations only after the real artifact builder has checked its controller closure. */
export function serviceRouteMap(inventory, manifest) {
  if (inventory?.schemaVersion !== 1 || manifest?.schemaVersion !== 1)
    throw Error("INVALID_ROUTE_INVENTORY_CONTRACT");
  const routes = [],
    privateRoutes = [],
    owners = new Map();
  for (const [service, descriptor] of Object.entries(manifest.services)) {
    if (descriptor.processorLanes?.length) continue;
    for (const controller of descriptor.controllers) {
      const endpoints = inventory.endpoints.filter((item) => item.controller === controller);
      if (!endpoints.length) throw Error("CONTROLLER_WITHOUT_REVIEWED_ROUTES:" + controller);
      for (const endpoint of endpoints) {
        if (endpoint.unresolvedPath || !endpoint.candidatePaths.length)
          throw Error("UNRESOLVED_SERVICE_ROUTE");
        for (const path of endpoint.candidatePaths) {
          const row = {
            service,
            method: endpoint.method,
            path,
            controller,
            handler: endpoint.handler,
          };
          if (/^\/api\/(?:health|internal)(?:\/|$)/.test(path)) {
            privateRoutes.push(row);
            continue;
          }
          const key = endpoint.method + " " + path.replace(/:[^/]+/g, ":parameter"),
            owner = owners.get(key);
          if (
            owner &&
            (owner.service !== service ||
              owner.controller !== controller ||
              owner.handler !== endpoint.handler)
          )
            throw Error(
              "AMBIGUOUS_HTTP_WRITER:" +
                key +
                ":" +
                [owner.service, owner.controller, owner.handler].join(".") +
                ":" +
                [service, controller, endpoint.handler].join("."),
            );
          if (!owner) routes.push(row);
          owners.set(key, row);
        }
      }
    }
  }
  routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  const selected = new Set(routes.map((route) => route.method + " " + route.path));
  const residualCandidates = inventory.endpoints
    .flatMap((item) =>
      item.candidatePaths.map((path) => ({
        method: item.method,
        path,
        controller: item.controller,
      })),
    )
    .filter(
      (row) =>
        !selected.has(row.method + " " + row.path) &&
        !/^\/api\/(?:health|internal)(?:\/|$)/.test(row.path),
    );
  return {
    schemaVersion: 1,
    activationApproved: false,
    scope:
      "prepared route ownership; residual declarations require registration/ACL review before a legacy fallback",
    routes,
    privateRoutes,
    residualCandidates,
  };
}
