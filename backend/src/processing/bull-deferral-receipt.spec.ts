import { expect, it, vi } from "vitest";
import { RedisQueueBackend } from "bullmq";
import { deferWithReceipt } from "./bull-deferral-receipt";
function fixture() {
  const client = {
    defineCommand: vi.fn(),
    runCommand: vi.fn().mockResolvedValue(0),
    get: vi.fn().mockResolvedValue(null),
  };
  const backend = Object.create(RedisQueueBackend.prototype);
  Object.defineProperties(backend, {
    client: { value: Promise.resolve(client) },
    toKey: { value: (id: string) => `bull:synthetic:${id}` },
    moveToDelayedArgs: {
      value: vi.fn(() => [
        ...Array.from({ length: 12 }, (_, i) => `key${i}`),
        "bull:synthetic:",
        100,
        "job",
        "token",
        2000,
        "1",
        "",
        "0",
        "",
      ]),
    },
  });
  const worker = { getBackend: () => backend, qualifiedName: "bull:synthetic" };
  const job = { id: "job", token: "token", delay: 0, queueQualifiedName: "bull:synthetic" };
  return { client, backend, worker, job };
}
it("records exact invocation receipt and uses skipAttempt without fetching another job", async () => {
  const f = fixture();
  await deferWithReceipt(f.worker as never, f.job as never, Date.now() + 2000);
  expect(f.backend.moveToDelayedArgs).toHaveBeenCalledWith(
    "job",
    expect.any(Number),
    "token",
    expect.any(Number),
    { skipAttempt: true },
  );
  expect(f.client.runCommand).toHaveBeenCalledOnce();
  expect(f.client.defineCommand).toHaveBeenCalledWith(
    "trixusReceiptedDeferralV1",
    expect.objectContaining({ numberOfKeys: 13 }),
  );
  expect(f.client.get).not.toHaveBeenCalled();
});
it("accepts only the exact persisted proof after response loss", async () => {
  const f = fixture();
  f.client.runCommand.mockRejectedValue(Error("lost"));
  f.client.get.mockImplementation(async (key) => {
    const args = f.client.runCommand.mock.calls[0][1];
    expect(key).toBe(args[12]);
    return args.at(-1);
  });
  await deferWithReceipt(f.worker as never, f.job as never, Date.now() + 2000);
  expect(f.client.runCommand).toHaveBeenCalledOnce();
});
it.each([null, "other-proof"])(
  "does not confirm absent or mismatched receipt %s",
  async (value) => {
    const f = fixture();
    f.client.runCommand.mockRejectedValue(Error("lost"));
    f.client.get.mockResolvedValue(value);
    await expect(
      deferWithReceipt(f.worker as never, f.job as never, Date.now() + 2000),
    ).rejects.toThrow("DEFERRAL_RECEIPT_UNKNOWN");
    expect(f.job.delay).toBe(0);
    expect(f.client.runCommand).toHaveBeenCalledOnce();
  },
);
it("does not confirm when proof read is unavailable", async () => {
  const f = fixture();
  f.client.runCommand.mockRejectedValue(Error("lost"));
  f.client.get.mockRejectedValue(Error("unavailable"));
  await expect(
    deferWithReceipt(f.worker as never, f.job as never, Date.now() + 2000),
  ).rejects.toThrow("unavailable");
  expect(f.job.delay).toBe(0);
});
it("rejects missing/non-owning token and unsupported backend without a command", async () => {
  const f = fixture();
  for (const token of ["", "0"])
    await expect(
      deferWithReceipt(f.worker as never, { ...f.job, token } as never, Date.now()),
    ).rejects.toThrow("INVALID_HELD_JOB");
  await expect(
    deferWithReceipt(
      { getBackend: () => ({}), qualifiedName: "bull:synthetic" } as never,
      f.job as never,
      Date.now(),
    ),
  ).rejects.toThrow("UNSUPPORTED_DEFERRAL_BACKEND");
  expect(f.client.runCommand).not.toHaveBeenCalled();
});
