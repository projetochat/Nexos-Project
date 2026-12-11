import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Test, type TestingModule } from "@nestjs/testing";
import { NestFactory } from "@nestjs/core";
import { PrismaService } from "../prisma/prisma.service";
import {
  IDENTITY_CLEANUP_ADMISSION,
  IdentitySessionCleanupWorker,
} from "../auth/identity-session-cleanup.worker";
import { IdentityMaintenanceModule } from "./identity-maintenance.module";
import { startIdentityMaintenance } from "./identity-maintenance.main";

let context: TestingModule | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function compose(admission?: () => boolean) {
  vi.stubEnv("TRIXUS_SESSION_CLEANUP_OWNER", "identity-worker");
  const execute = vi.fn().mockResolvedValue(0);
  const query = vi.fn().mockResolvedValue([{ acquired: true }]);
  const transaction = vi.fn((work, _options?: unknown) =>
    work({ $executeRaw: execute, $queryRaw: query }),
  );
  context = await Test.createTestingModule({
    imports: [IdentityMaintenanceModule.register(admission)],
  })
    .overrideProvider(PrismaService)
    .useValue({ $transaction: transaction })
    .compile();
  await context.init();
  return { execute, query, transaction, worker: context.get(IdentitySessionCleanupWorker) };
}

describe("identity cleanup admission before startup hooks", () => {
  it.each([
    undefined,
    () => false,
    () => {
      throw Error("synthetic callback failure");
    },
  ])("blocks the immediate startup prune without confirmed ownership", async (admission) => {
    const { transaction, worker } = await compose(admission);
    await expect(worker.prune()).resolves.toBe(0);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("uses the injected live gate for the first prune and prevents a later transaction", async () => {
    let allowed = true;
    const { execute, query, transaction, worker } = await compose(() => allowed);
    await transaction.mock.results[0].value;
    expect(transaction).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0][0].sql).toContain("pg_try_advisory_xact_lock");
    expect(execute.mock.calls[0][0].sql).toContain("LIMIT 1000");
    expect(transaction.mock.calls[0][1]).toEqual({ maxWait: 5000, timeout: 30000 });
    allowed = false;
    await expect(worker.prune()).resolves.toBe(0);
    expect(transaction).toHaveBeenCalledOnce();
  });

  it.each([undefined, () => true])(
    "registers the entry callback before creating the Nest context",
    async (admission) => {
      vi.stubEnv("TRIXUS_SESSION_CLEANUP_OWNER", "identity-worker");
      vi.stubEnv("DATABASE_URL", "postgresql://synthetic:synthetic@127.0.0.1/disposable");
      const app = { enableShutdownHooks: vi.fn() };
      const create = vi
        .spyOn(NestFactory, "createApplicationContext")
        .mockResolvedValue(app as never);
      await expect(startIdentityMaintenance(false, admission)).resolves.toBe(app);
      const module = create.mock.calls[0][0] as ReturnType<
        typeof IdentityMaintenanceModule.register
      >;
      const provider = module.providers?.find(
        (p) => typeof p === "object" && "provide" in p && p.provide === IDENTITY_CLEANUP_ADMISSION,
      ) as { useValue: () => boolean };
      expect(provider.useValue()).toBe(admission === undefined ? false : true);
      expect(app.enableShutdownHooks).toHaveBeenCalledOnce();
    },
  );
});
