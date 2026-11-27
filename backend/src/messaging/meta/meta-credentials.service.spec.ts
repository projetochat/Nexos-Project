import { describe, it, expect } from "vitest";
import { MetaCredentialsService } from "./meta-credentials.service";
const key = "ab".repeat(32);
const config = { get: () => key };
describe("Meta credentials", () => {
  it("authenticates the tenant and resource binding and never stores plaintext", () => {
    const s = new MetaCredentialsService(config as never),
      box = s.seal({ token: "synthetic-secret" }, "tenant-a", "app-a");
    expect(JSON.stringify(box)).not.toContain("synthetic-secret");
    expect(s.open(box, "tenant-a", "app-a")).toEqual({ token: "synthetic-secret" });
    expect(() => s.open(box, "tenant-b", "app-a")).toThrow();
    expect(() => s.open(box, "tenant-a", "app-b")).toThrow();
    expect(() =>
      s.open({ ...box, tag: Buffer.alloc(16).toString("base64") }, "tenant-a", "app-a"),
    ).toThrow();
  });
  it("uses a fresh nonce for each write and rejects an absent encryption key", () => {
    const s = new MetaCredentialsService(config as never);
    expect(s.seal("same", "t", "a").iv).not.toBe(s.seal("same", "t", "a").iv);
    expect(() =>
      new MetaCredentialsService({ get: () => undefined } as never).seal("x", "t", "a"),
    ).toThrow("proteção");
  });
});
