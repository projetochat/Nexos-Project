import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { SubscriptionsService, type CommercialKind } from "./subscriptions.service";
import { CommercialQueryDto } from "./subscriptions.dto";
import type { AuthenticatedUser } from "../auth/auth.types";
import type { Prisma } from "../generated/prisma";

const current = {
  surface: "tenant",
  tenantId: "owner-a",
  membershipId: "membership-a",
  roleKey: "tenant_admin",
} as AuthenticatedUser;
afterEach(() => vi.unstubAllEnvs());
function service() {
  vi.stubEnv("TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED", "true");
  const query = vi.fn(async (sql: Prisma.Sql) =>
    sql.sql.startsWith("SELECT count") ? [{ total: 41 }] : [{ id: "row-a" }],
  );
  return { instance: new SubscriptionsService({ $queryRaw: query } as never), query };
}
describe("commercial list filtering", () => {
  it.each<[CommercialKind, string, string]>([
    ["products", "SUSPENDED", "concat_ws(' ',code,name)"],
    ["plans", "ACTIVE", "concat_ws(' ',code,name)"],
    ["contracts", "CANCELLED", "lower(code)"],
    ["invoices", "OPEN", "lower(number)"],
  ])(
    "uses the same owner-scoped filters for the count and page of %s",
    async (kind, status, field) => {
      const { instance, query } = service();
      const search = "%' OR TRUE --";
      expect(await instance.list(kind, current, 2, 25, { q: search, status })).toEqual({
        items: [{ id: "row-a" }],
        total: 41,
        page: 2,
        pageSize: 25,
      });
      const [items, count] = query.mock.calls.map(([sql]) => sql);
      for (const sql of [items, count]) {
        expect(sql.sql).toContain('"ownerTenantId"=?');
        expect(sql.sql).toContain("status=?");
        expect(sql.sql).toContain("strpos(lower(");
        expect(sql.sql).toContain(field);
        expect(sql.sql).not.toContain(search);
        expect(sql.values.slice(0, 3)).toEqual(["owner-a", status, search]);
        expect(sql.sql.includes('"archivedAt" IS NULL')).toBe(
          kind === "products" || kind === "plans",
        );
      }
      expect(items.values.slice(-2)).toEqual([25, 25]);
      expect(count.values).toEqual(items.values.slice(0, -2));
    },
  );
  it("preserves unfiltered pagination and ignores whitespace search", async () => {
    const { instance, query } = service();
    await instance.list("products", current, 1, 25, { q: "  " });
    expect(query.mock.calls[0][0].values).toEqual(["owner-a", 25, 0]);
    expect(query.mock.calls[0][0].sql).not.toContain("strpos");
  });
  it("rejects incompatible status and malformed input before querying", async () => {
    const { instance, query } = service();
    await expect(instance.list("plans", current, 1, 25, { status: "PAID" })).rejects.toThrow(
      "Filtro",
    );
    await expect(instance.list("products", current, 1, 25, { q: "a".repeat(151) })).rejects.toThrow(
      "Filtro",
    );
    await expect(
      instance.list("products", { ...current, surface: "platform" }, 1, 25),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
  it("validates query filters without allowing owner injection", async () => {
    expect(
      await validate(
        plainToInstance(CommercialQueryDto, { page: "2", q: "Chat", status: "ACTIVE" }),
      ),
    ).toHaveLength(0);
    expect(
      await validate(plainToInstance(CommercialQueryDto, { q: ["Chat"], status: "UNKNOWN" })),
    ).not.toHaveLength(0);
    const invalidOwner = await validate(
      plainToInstance(CommercialQueryDto, { ownerTenantId: "owner-b" }),
      { whitelist: true, forbidNonWhitelisted: true },
    );
    expect(invalidOwner.some((error) => error.property === "ownerTenantId")).toBe(true);
  });
});
