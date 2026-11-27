import test from "node:test";
import assert from "node:assert/strict";
import { assertServiceCodeBoundary } from "./service-boundaries.mjs";

test("domain builds reject the full identity issuer through any transitive dependency", () => {
  for (const service of ["chat", "tickets", "subscriptions", "directory", "tasks", "campaigns"]) {
    assert.throws(
      () => assertServiceCodeBoundary(service, ["backend/src/auth/auth.service.ts"]),
      /IDENTITY_ISSUANCE_DEPENDENCY_FORBIDDEN/,
    );
    assert.equal(
      assertServiceCodeBoundary(service, ["backend/src/auth/access-session-verifier.ts"])
        .identityIssuance,
      false,
    );
  }
});
test("only identity and the explicit legacy Control participant include issuance", () => {
  for (const service of ["identity", "control"])
    assert.equal(
      assertServiceCodeBoundary(service, ["backend/src/auth/auth.service.ts"]).identityIssuance,
      true,
    );
  assert.throws(
    () => assertServiceCodeBoundary("identity", ["backend/src/app.module.ts"]),
    /MONOLITH_COMPOSITION_FORBIDDEN/,
  );
});
