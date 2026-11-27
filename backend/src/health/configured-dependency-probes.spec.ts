import { expect, it, vi } from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerConfiguredDependencyProbes } from "./configured-dependency-probes";
it("ignores missing opt-in and rejects malformed/private probe targets before registration", () => {
  const readiness = { register: vi.fn() };
  registerConfiguredDependencyProbes(readiness as never, {});
  expect(readiness.register).not.toHaveBeenCalled();
  for (const probe of [
    { name: "database", kind: "redis", environment: "REDIS_URL" },
    { name: "provider", kind: "http", environment: "TRIXUS_TARGET", extra: "private" },
    { name: "provider", kind: "http", environment: "TRIXUS_TARGET" },
  ])
    expect(() =>
      registerConfiguredDependencyProbes(readiness as never, {
        TRIXUS_READINESS_PROBES: JSON.stringify([probe]),
        REDIS_URL: "redis://127.0.0.1:1",
        TRIXUS_TARGET: "https://user:secret@fixture.invalid/health",
      }),
    ).toThrow();
});
it("checks owned directory by exclusive temporary file and removes it, reporting missing directory as failure", async () => {
  const folder = await mkdtemp(join(tmpdir(), "trixus-probe-test-"));
  let probe!: () => Promise<boolean>;
  try {
    registerConfiguredDependencyProbes(
      {
        register: (_name: string, work: typeof probe) => {
          probe = work;
        },
      } as never,
      {
        TRIXUS_READINESS_PROBES: JSON.stringify([
          { name: "storage", kind: "directory", environment: "TRIXUS_STORAGE_ROOT" },
        ]),
        TRIXUS_STORAGE_ROOT: folder,
      },
    );
    expect(await probe()).toBe(true);
    expect(await readdir(folder)).toEqual([]);
    await rm(folder, { recursive: true });
    await expect(probe()).rejects.toThrow();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
