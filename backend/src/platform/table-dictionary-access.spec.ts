import "reflect-metadata";
import { describe, it, expect } from "vitest";
import { GUARDS_METADATA, PATH_METADATA, METHOD_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { PlatformAdministrationController } from "./platform-administration.controller";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PLATFORM_PERMISSIONS_KEY, PLATFORM_PERMISSIONS } from "./platform-auth.decorator";
import { CENTRAL_PERMISSIONS } from "../auth/central-permissions";

describe("table dictionary endpoint", () => {
  it("is a read-only, authenticated root-authority endpoint requiring settings management", () => {
    const handler = PlatformAdministrationController.prototype.tableDictionary;
    expect(Reflect.getMetadata(PATH_METADATA, PlatformAdministrationController)).toBe("platform");
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe("table-dictionary");
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(GUARDS_METADATA, PlatformAdministrationController)).toEqual([
      JwtAuthGuard,
      PlatformAuthGuard,
    ]);
    expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, handler)).toEqual([]);
    expect(Reflect.getMetadata("permissions", handler)).toEqual(["settings.manage"]);
    expect(CENTRAL_PERMISSIONS).toContain("platform.table_dictionary.read");
    expect(PLATFORM_PERMISSIONS).toContain("platform.table_dictionary.read");
  });
  it("passes the server-validated current tenant to the scoped metadata service", () => {
    const current = { tenantId: "validated-root" } as never;
    const result = { tables: [], customFields: [] };
    const platform = {
      tableDictionary: (actor: unknown) => {
        expect(actor).toBe(current);
        return result;
      },
    };
    const controller = new PlatformAdministrationController(platform as never);
    expect(controller.tableDictionary(current)).toBe(result);
  });
});
