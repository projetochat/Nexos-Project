import { expect, it, vi } from "vitest";
import { DeferralReceiptCoordinator } from "./deferral-receipt";
async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}
it("starts the move only once and waits for explicit successful acknowledgement", async () => {
  let resolve!: () => void;
  const move = vi.fn(() => new Promise<void>((r) => (resolve = r)));
  const c = new DeferralReceiptCoordinator(move);
  const first = c.start();
  const second = c.start();
  expect(first).toBe(second);
  expect(move).toHaveBeenCalledOnce();
  expect(c.state).toBe("MOVING");
  const done = vi.fn();
  first.then(done);
  await flush();
  expect(done).not.toHaveBeenCalled();
  resolve();
  await first;
  expect(c.state).toBe("CONFIRMED");
  expect(done).toHaveBeenCalledOnce();
});
it.each(["reject", "throw"])(
  "keeps %s pending without retry, resolution or rejection",
  async (kind) => {
    const move = vi.fn(() => {
      if (kind === "throw") throw Error("synthetic private detail");
      return Promise.reject(Error("synthetic private detail"));
    });
    const c = new DeferralReceiptCoordinator(move);
    const completion = c.start();
    const done = vi.fn(),
      failed = vi.fn();
    completion.then(done, failed);
    await flush();
    expect(c.state).toBe("PENDING_VERIFICATION");
    expect(done).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(c.start()).toBe(completion);
    expect(move).toHaveBeenCalledOnce();
    expect(c.confirmAfterTrustedVerification()).toBe(true);
    await completion;
    expect(done).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
    expect(c.confirmAfterTrustedVerification()).toBe(false);
  },
);
it("rejects premature verification and accepts late confirmation idempotently", async () => {
  let reject!: (e: Error) => void;
  const move = vi.fn(() => new Promise<void>((_, r) => (reject = r)));
  const c = new DeferralReceiptCoordinator(move);
  expect(c.confirmAfterTrustedVerification()).toBe(false);
  const completion = c.start();
  expect(c.confirmAfterTrustedVerification()).toBe(false);
  reject(Error("lost receipt"));
  await flush();
  expect(c.state).toBe("PENDING_VERIFICATION");
  expect(c.confirmAfterTrustedVerification()).toBe(true);
  expect(c.confirmAfterTrustedVerification()).toBe(false);
  await completion;
  expect(c.state).toBe("CONFIRMED");
  expect(move).toHaveBeenCalledOnce();
});
it("does not expose captured failure details as receipt state", async () => {
  const c = new DeferralReceiptCoordinator(() => Promise.reject(Error("private")));
  c.start();
  await flush();
  expect(c.state).toBe("PENDING_VERIFICATION");
  expect(JSON.stringify(c)).not.toContain("private");
});
it("keeps a hanging move unresolved and rejects verification while still moving", async () => {
  const move = vi.fn(() => new Promise<void>(() => {}));
  const c = new DeferralReceiptCoordinator(move);
  const completion = c.start(),
    done = vi.fn(),
    failed = vi.fn();
  completion.then(done, failed);
  await flush();
  expect(c.state).toBe("MOVING");
  expect(c.confirmAfterTrustedVerification()).toBe(false);
  expect(c.start()).toBe(completion);
  expect(move).toHaveBeenCalledOnce();
  await flush();
  expect(done).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();
});
it("returns the same completion when move synchronously reenters start", async () => {
  let reentrant: Promise<void> | undefined, finish!: () => void;
  const move = vi.fn(() => {
    reentrant = c.start();
    return new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  const c = new DeferralReceiptCoordinator(move);
  const completion = c.start();
  expect(reentrant).toBe(completion);
  expect(move).toHaveBeenCalledOnce();
  expect(c.state).toBe("MOVING");
  finish();
  await completion;
  expect(c.state).toBe("CONFIRMED");
  expect(c.start()).toBe(completion);
  expect(move).toHaveBeenCalledOnce();
});
