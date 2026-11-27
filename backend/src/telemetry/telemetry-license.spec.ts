import { describe, it, expect } from "vitest";
import {
  CONTROL_FEATURE_KEYS,
  CONTROL_LIMIT_KEYS,
  validateControlPolicy,
  resolveControlAvailability,
} from "../control/control-policy";
import { coerceFeatures } from "../platform/plan-entitlement.service";
import { recognizedModuleFeature } from "../platform/product-license";
const policy = () => ({
  schemaVersion: 1,
  tenantId: "a",
  revision: 1,
  mode: "legacy",
  composition: null,
  features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, true])),
  limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 1])),
  compatibility: { planCode: "CONTROL", status: "ACTIVE", planId: null, subscriptionId: null },
});
describe("telemetry entitlement extension", () => {
  it("keeps existing persisted policy valid without granting telemetry", () => {
    const p = validateControlPolicy(policy(), "a");
    expect(p.features.telemetry).toBeUndefined();
    expect(resolveControlAvailability(p, true).features.telemetry).toBeUndefined();
  });
  it("accepts explicit opt-in and preserves it in root projection", () => {
    const p = policy();
    Object.assign(p.features, { telemetry: true });
    expect(resolveControlAvailability(validateControlPolicy(p, "a"), true).features.telemetry).toBe(
      true,
    );
  });
  it("preserves explicit opt-out on the root", () => {
    const p = policy();
    Object.assign(p.features, { telemetry: false });
    expect(resolveControlAvailability(validateControlPolicy(p, "a"), true).features.telemetry).toBe(
      false,
    );
  });
  it.each([null, 1, "true", {}])("rejects malformed optional feature %j", (value) => {
    const p = policy();
    Object.assign(p.features, { telemetry: value });
    expect(() => validateControlPolicy(p, "a")).toThrow();
  });
  it("does not accept arbitrary feature names", () => {
    const p = policy();
    Object.assign(p.features, { invented: true });
    expect(() => validateControlPolicy(p, "a")).toThrow();
  });
  it("defaults closed and recognizes the explicit product key", () => {
    expect(coerceFeatures({}).telemetry).not.toBe(true);
    expect(recognizedModuleFeature("telemetry")).toBe("telemetry");
  });
});
