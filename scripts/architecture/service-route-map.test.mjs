import test from "node:test";
import assert from "node:assert/strict";
import { serviceRouteMap } from "./service-route-map.mjs";

const endpoint = (controller, handler, path) => ({
  controller,
  handler,
  method: "PATCH",
  candidatePaths: [path],
});
const manifest = {
  schemaVersion: 1,
  services: { control: { controllers: ["Configuration", "Administration"] } },
};

test("rejects two handlers in one service for the same public operation", () => {
  for (const alias of [":id", ":tenantId"]) {
    assert.throws(
      () =>
        serviceRouteMap(
          {
            schemaVersion: 1,
            endpoints: [
              endpoint("Configuration", "update", "/api/platform/tenants/:id/configuration"),
              endpoint(
                "Administration",
                "updateAlias",
                `/api/platform/tenants/${alias}/configuration`,
              ),
            ],
          },
          manifest,
        ),
      /AMBIGUOUS_HTTP_WRITER/,
    );
  }
});

test("retains distinct public operations and shared private health endpoints", () => {
  const result = serviceRouteMap(
    {
      schemaVersion: 1,
      endpoints: [
        endpoint("Configuration", "update", "/api/platform/tenants/:id/configuration"),
        endpoint("Administration", "updatePlan", "/api/platform/plans/:id"),
        endpoint("Configuration", "health", "/api/health"),
        endpoint("Administration", "health", "/api/health"),
      ],
    },
    manifest,
  );
  assert.equal(result.routes.length, 2);
  assert.equal(result.privateRoutes.length, 2);
  assert.equal(result.residualCandidates.length, 0);
});
