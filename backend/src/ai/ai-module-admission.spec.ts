import "reflect-metadata";
import { it, expect } from "vitest";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { AiController } from "./ai.controller";
import { TENANT_FEATURE_KEY } from "../platform/tenant-feature.decorator";
import { TenantFeatureGuard } from "../platform/tenant-feature.guard";
it("keeps universal registration independent of Tickets and scopes execution to its module", () => {
  expect(Reflect.getMetadata(TENANT_FEATURE_KEY, AiController)).toBeUndefined();
  const guards = Reflect.getMetadata(GUARDS_METADATA, AiController);
  expect(guards).toContain(TenantFeatureGuard);
  expect(guards.map((g: { name: string }) => g.name)).toEqual(
    expect.arrayContaining(["JwtAuthGuard", "PermissionsGuard"]),
  );
  expect(Reflect.getMetadata(TENANT_FEATURE_KEY, AiController.prototype.runChat)).toBe("chat");
  expect(Reflect.getMetadata(TENANT_FEATURE_KEY, AiController.prototype.summaryTicket)).toBe(
    "tickets",
  );
});
