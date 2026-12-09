import { describe, it, expect, vi } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { withMigrationExecutorLock } from "./migration-executor-lock.mjs";
describe("release admission remains held when outcome is uncertain", () => {
  it("does not clear admission after work rejection", async () => {
    const db = {
      $transaction: vi.fn((work) => work(db)),
      $executeRawUnsafe: vi.fn().mockResolvedValue(1),
      $queryRawUnsafe: vi.fn().mockResolvedValue([{ id: "single-release" }]),
    };
    await expect(
      withMigrationExecutorLock(db, async () => {
        throw Error("P1017 ambiguous commit");
      }),
    ).rejects.toThrow("P1017");
    expect(
      db.$executeRawUnsafe.mock.calls.filter(([sql]) => sql.includes("SET state='DONE'")),
    ).toHaveLength(0);
  });
  it("refuses success when final holder comparison no longer matches", async () => {
    const db = {
      $transaction: vi.fn((work) => work(db)),
      $executeRawUnsafe: vi
        .fn()
        .mockImplementation(async (sql) => (sql.includes("SET state='DONE'") ? 0 : 1)),
      $queryRawUnsafe: vi.fn().mockResolvedValue([{ id: "single-release" }]),
    };
    await expect(withMigrationExecutorLock(db, async () => undefined)).rejects.toThrow(
      "GUARD_LOST",
    );
  });
  it("keeps the bootstrap guard outside public so Prisma can initialize a clean database", async () => {
    const statements = [];
    const db = {
      $transaction: vi.fn((work) => work(db)),
      $executeRawUnsafe: vi.fn(async (sql) => {
        statements.push(sql);
        return 1;
      }),
      $queryRawUnsafe: vi.fn(async (sql) =>
        sql.includes("to_regclass") ? [{ relation: null }] : [{ id: "single-release" }],
      ),
    };
    await withMigrationExecutorLock(db, async () => undefined);
    expect(
      statements.some((sql) =>
        sql.includes("CREATE TABLE IF NOT EXISTS trixus_release_control.release_execution_guard"),
      ),
    ).toBe(true);
    expect(
      statements.some((sql) =>
        sql.includes("CREATE TABLE IF NOT EXISTS public.release_execution_guard"),
      ),
    ).toBe(false);
    expect(
      db.$queryRawUnsafe.mock.calls
        .map(([sql]) => sql)
        .filter((sql) => sql.startsWith("INSERT INTO ")),
    ).toEqual([
      expect.stringContaining("INSERT INTO trixus_release_control.release_execution_guard"),
    ]);
  });
  it("claims the legacy public guard before the control guard for old-release compatibility", async () => {
    const statements = [];
    const db = {
      $transaction: vi.fn((work) => work(db)),
      $executeRawUnsafe: vi.fn(async (sql) => {
        statements.push(sql);
        return 1;
      }),
      $queryRawUnsafe: vi.fn(async (sql, relation) => {
        if (sql.includes("to_regclass"))
          return [
            {
              relation:
                relation === "public.release_execution_guard" ? "release_execution_guard" : null,
            },
          ];
        return [{ id: "single-release" }];
      }),
    };
    await withMigrationExecutorLock(db, async () => undefined);
    const claims = db.$queryRawUnsafe.mock.calls.filter(([sql]) => sql.startsWith("INSERT INTO "));
    expect(claims.map(([sql]) => sql)).toEqual([
      expect.stringContaining("INSERT INTO public.release_execution_guard"),
      expect.stringContaining("INSERT INTO trixus_release_control.release_execution_guard"),
    ]);
    expect(
      statements.filter((sql) => sql.includes("SET state='DONE'")).map((sql) => sql),
    ).toHaveLength(2);
  });
  it("rejects a changed bootstrap before a database client can be used", async () => {
    const root = await mkdtemp(join(tmpdir(), "trixus-guard-checksum-"));
    try {
      const scripts = join(root, "backend/scripts"),
        migrations = join(root, "backend/prisma/migrations");
      await mkdir(scripts, { recursive: true });
      const helper = await readFile(
        new URL("./migration-executor-lock.mjs", import.meta.url),
        "utf8",
      );
      await writeFile(join(scripts, "guard.mjs"), helper);
      for (const name of [
        "20261105012000_release_execution_guard",
        "20261105014000_release_executor_identity",
      ]) {
        await mkdir(join(migrations, name), { recursive: true });
        const content = await readFile(
          new URL("../prisma/migrations/" + name + "/migration.sql", import.meta.url),
          "utf8",
        );
        await writeFile(
          join(migrations, name, "migration.sql"),
          content + (name.includes("12000") ? "\n-- unreviewed alteration" : ""),
        );
      }
      await expect(import(pathToFileURL(join(scripts, "guard.mjs")).href)).rejects.toThrow(
        "BOOTSTRAP_CHECKSUM_MISMATCH",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
