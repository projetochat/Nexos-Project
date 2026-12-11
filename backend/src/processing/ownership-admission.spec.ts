import { describe, expect, it } from "vitest";
import { OwnershipAdmission } from "./ownership-admission";

function fixture() {
  let time = 0;
  const gate = new OwnershipAdmission(() => time, 5000, 1000);
  return {
    gate,
    at: (value: number) => {
      time = value;
    },
  };
}

describe("ownership admission conservative deadline", () => {
  it("blocks work before full acquisition acknowledgement", () => {
    const { gate } = fixture();
    expect(gate.canStartWork()).toBe(false);
    expect(() => gate.assertCanStartWork()).toThrow("ADMISSION_BLOCKED");
    const ticket = gate.beginAcquisition();
    expect(gate.canStartWork()).toBe(false);
    expect(gate.confirm(ticket)).toBe(true);
    expect(gate.canStartWork()).toBe(true);
  });

  it("measures the deadline from operation start, not its response", () => {
    const { gate, at } = fixture();
    const ticket = gate.beginAcquisition();
    at(2000);
    expect(gate.confirm(ticket)).toBe(true);
    at(3999);
    expect(gate.canStartWork()).toBe(true);
    at(4000);
    expect(gate.canStartWork()).toBe(false);
    expect(gate.blockReason).toBe("EXPIRED");
  });

  it("does not extend a deadline on transient failure", () => {
    const { gate, at } = fixture();
    gate.confirm(gate.beginAcquisition());
    at(1000);
    const renewal = gate.beginRenewal();
    at(2000);
    gate.fail(renewal);
    expect(gate.canStartWork()).toBe(true);
    at(4000);
    expect(gate.canStartWork()).toBe(false);
    expect(gate.confirm(renewal)).toBe(false);
  });

  it("accepts a new confirmed renewal only while the old lease is still locally valid", () => {
    const { gate, at } = fixture();
    gate.confirm(gate.beginAcquisition());
    at(2000);
    const renewal = gate.beginRenewal();
    at(3000);
    expect(gate.confirm(renewal)).toBe(true);
    at(5999);
    expect(gate.canStartWork()).toBe(true);
    at(6000);
    expect(gate.canStartWork()).toBe(false);
  });

  it("rejects late renewal acknowledgement even without an intervening poll", () => {
    const { gate, at } = fixture();
    gate.confirm(gate.beginAcquisition());
    at(3000);
    const renewal = gate.beginRenewal();
    at(4000);
    expect(gate.confirm(renewal)).toBe(false);
    expect(gate.blockReason).toBe("EXPIRED");
    expect(() => gate.beginAcquisition()).toThrow();
  });

  it("does not begin renewal if the deadline passes between its clock checks", () => {
    const times = [0, 0, 3999, 4000];
    const gate = new OwnershipAdmission(() => times.shift() ?? 4000, 5000, 1000);
    gate.confirm(gate.beginAcquisition());
    expect(() => gate.beginRenewal()).toThrow("ADMISSION_BLOCKED");
    expect(gate.blockReason).toBe("EXPIRED");
  });

  it.each(["OWNERSHIP_LOST", "CLOSED"] as const)("does not reopen after %s", (reason) => {
    const { gate } = fixture();
    gate.confirm(gate.beginAcquisition());
    const renewal = gate.beginRenewal();
    gate.block(reason);
    expect(gate.confirm(renewal)).toBe(false);
    expect(gate.canStartWork()).toBe(false);
    expect(() => gate.beginRenewal()).toThrow();
    gate.block("EXPIRED");
    expect(gate.blockReason).toBe(reason);
  });

  it("blocks immediately on explicit loss", () => {
    const { gate } = fixture();
    gate.confirm(gate.beginAcquisition());
    gate.fail(gate.beginRenewal(), true);
    expect(gate.blockReason).toBe("OWNERSHIP_LOST");
  });

  it("prevents overlap and ignores forged or superseded acknowledgements", () => {
    const { gate } = fixture();
    const acquisition = gate.beginAcquisition();
    expect(() => gate.beginAcquisition()).toThrow();
    expect(gate.confirm({ token: Symbol() })).toBe(false);
    expect(gate.confirm(acquisition)).toBe(true);
    const renewal = gate.beginRenewal();
    expect(() => gate.beginRenewal()).toThrow("OPERATION_PENDING");
    expect(gate.confirm(acquisition)).toBe(false);
    expect(gate.confirm(renewal)).toBe(true);
  });

  it.each([-1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "fails closed for invalid clock %s",
    (value) => {
      const { gate, at } = fixture();
      gate.confirm(gate.beginAcquisition());
      at(value);
      expect(gate.canStartWork()).toBe(false);
      at(0);
      expect(gate.canStartWork()).toBe(false);
      expect(gate.blockReason).toBe("CLOCK_INVALID");
    },
  );

  it("fails closed if the monotonic clock moves backwards or throws", () => {
    const { gate, at } = fixture();
    at(100);
    gate.confirm(gate.beginAcquisition());
    at(99);
    expect(gate.canStartWork()).toBe(false);
    const throwing = new OwnershipAdmission(
      () => {
        throw Error("synthetic");
      },
      5000,
      1000,
    );
    expect(throwing.canStartWork()).toBe(false);
    expect(throwing.blockReason).toBe("CLOCK_INVALID");
  });

  it("rejects an acquisition acknowledgement past its conservative deadline", () => {
    const { gate, at } = fixture();
    const ticket = gate.beginAcquisition();
    at(4000);
    expect(gate.confirm(ticket)).toBe(false);
    expect(gate.blockReason).toBe("EXPIRED");
  });

  it("does not admit work with an unsafe calculated deadline", () => {
    const gate = new OwnershipAdmission(() => Number.MAX_SAFE_INTEGER - 1, 5000, 1000);
    expect(gate.confirm(gate.beginAcquisition())).toBe(false);
    expect(gate.canStartWork()).toBe(false);
  });

  it.each([
    [0, 1],
    [5000, 0],
    [5000, 5000],
    [5000, -1],
    [Infinity, 1],
    [5000, NaN],
    [5000.5, 1000],
    [5000, 1000.5],
    [Number.MAX_SAFE_INTEGER + 1, 1000],
  ])("rejects invalid budgets %s/%s", (ttl, margin) => {
    expect(() => new OwnershipAdmission(() => 0, ttl, margin)).toThrow("INVALID_BUDGET");
  });
});

describe("ownership admission terminal observers", () => {
  it.each(["OWNERSHIP_LOST", "CLOSED", "EXPIRED", "CLOCK_INVALID"] as const)(
    "notifies synchronously once after closing for %s",
    (reason) => {
      const { gate } = fixture();
      gate.confirm(gate.beginAcquisition());
      const renewal = gate.beginRenewal();
      const seen: unknown[] = [];
      gate.onBlocked((value) => {
        seen.push([value, gate.canStartWork(), gate.confirm(renewal)]);
      });
      gate.block(reason);
      expect(seen).toEqual([[reason, false, false]]);
      gate.block("CLOSED");
      gate.canStartWork();
      expect(seen).toHaveLength(1);
    },
  );
  it("notifies clock expiry and late acknowledgement only once", () => {
    const { gate, at } = fixture();
    const seen: string[] = [];
    gate.onBlocked((reason) => {
      seen.push(reason);
    });
    gate.confirm(gate.beginAcquisition());
    at(3000);
    const renewal = gate.beginRenewal();
    at(4000);
    expect(gate.confirm(renewal)).toBe(false);
    gate.canStartWork();
    expect(seen).toEqual(["EXPIRED"]);
  });
  it("notifies an observer registered after terminal immediately once", () => {
    const { gate } = fixture();
    gate.block("CLOSED");
    let count = 0;
    const unsubscribe = gate.onBlocked((reason) => {
      expect(reason).toBe("CLOSED");
      count++;
    });
    unsubscribe();
    gate.block("OWNERSHIP_LOST");
    expect(count).toBe(1);
  });
  it("honors unsubscribe, including another observer removed during notification", () => {
    const { gate } = fixture();
    const seen: string[] = [];
    let removeSecond = () => {};
    gate.onBlocked(() => {
      seen.push("first");
      removeSecond();
    });
    removeSecond = gate.onBlocked(() => {
      seen.push("second");
    });
    const remove = gate.onBlocked(() => {
      seen.push("removed");
    });
    remove();
    remove();
    gate.block("CLOSED");
    expect(seen).toEqual(["first"]);
  });
  it("isolates thrown and accidentally rejected async observers without waiting", async () => {
    const { gate } = fixture();
    const seen: string[] = [];
    gate.onBlocked(() => {
      throw Error("synthetic observer");
    });
    gate.onBlocked(async () => {
      throw Error("synthetic async observer");
    });
    gate.onBlocked(() => {
      seen.push("last");
    });
    expect(() => gate.block("CLOSED")).not.toThrow();
    expect(seen).toEqual(["last"]);
    expect(gate.canStartWork()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
