import { describe, expect, it } from "vitest";
import {
  validateRoutingParticipants,
  validateVacationCoverage,
} from "./conversation-routing-validation";
const members = [
  { id: "a", tenantId: "t", active: true, departmentIds: ["d"] },
  { id: "b", tenantId: "t", active: true, departmentIds: ["d"] },
  { id: "foreign", tenantId: "other", active: true, departmentIds: ["d"] },
  { id: "inactive", tenantId: "t", active: false, departmentIds: ["d"] },
  { id: "outside", tenantId: "t", active: true, departmentIds: ["other"] },
];
describe("routing configuration boundaries", () => {
  it("accepts ordered department participants", () => {
    expect(() => validateRoutingParticipants("t", "d", ["b", "a"], members)).not.toThrow();
  });
  it.each(["foreign", "inactive", "outside", "missing"])("rejects participant %s", (id) => {
    expect(() => validateRoutingParticipants("t", "d", [id], members)).toThrow();
  });
  it("rejects duplicate participants", () => {
    expect(() => validateRoutingParticipants("t", "d", ["a", "a"], members)).toThrow();
  });
  const plan = { enabled: true, startsAt: 10, endsAt: 20, substituteMembershipId: "b" };
  it("accepts valid coverage", () => {
    expect(() => validateVacationCoverage("t", "a", plan, members)).not.toThrow();
  });
  it.each(["a", "foreign", "inactive", "missing", null])(
    "rejects substitute %s",
    (substituteMembershipId) => {
      expect(() =>
        validateVacationCoverage("t", "a", { ...plan, substituteMembershipId }, members),
      ).toThrow();
    },
  );
  it.each([NaN, Infinity, 30])("rejects invalid start %s", (startsAt) => {
    expect(() => validateVacationCoverage("t", "a", { ...plan, startsAt }, members)).toThrow();
  });
  it("retains disabled incomplete plans", () => {
    expect(() =>
      validateVacationCoverage(
        "t",
        "a",
        { ...plan, enabled: false, startsAt: NaN, substituteMembershipId: null },
        members,
      ),
    ).not.toThrow();
  });
});
