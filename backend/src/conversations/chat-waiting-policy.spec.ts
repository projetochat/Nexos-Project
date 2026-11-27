import { describe, it, expect } from "vitest";
import {
  defaultChatWaitingConfiguration,
  validateChatWaitingConfiguration,
  firstUnansweredMessage,
  effectivePublicResponseTime,
  waitingStage,
  popupIntervalElapsed,
  type WaitingMessageFact,
} from "./chat-waiting-policy";
const date = (minutes: number) => new Date(Date.UTC(2026, 10, 18, 10, minutes));
const fact = (
  id: string,
  minute: number,
  patch: Partial<WaitingMessageFact> = {},
): WaitingMessageFact => ({
  id,
  direction: "INBOUND",
  type: "TEXT",
  status: "SENT",
  createdAt: date(minute),
  ...patch,
});
function active() {
  const c = defaultChatWaitingConfiguration();
  c.enabled = true;
  c.queues.ativas = { enabled: true, agentMinutes: 10, supervisionMinutes: 20 };
  return c;
}
describe("waiting configuration", () => {
  it("defaults to disabled with a configurable thirty-minute interval", () => {
    const c = defaultChatWaitingConfiguration();
    expect(c.enabled).toBe(false);
    expect(c.popupIntervalMinutes).toBe(30);
    expect(
      Object.values(c.queues).every(
        (q) => !q.enabled && q.agentMinutes === null && q.supervisionMinutes === null,
      ),
    ).toBe(true);
    expect(validateChatWaitingConfiguration(c)).toEqual(c);
  });
  it("requires both times only for activated queues and a larger supervision limit", () => {
    const c = active();
    expect(validateChatWaitingConfiguration(c)).toEqual(c);
    for (const value of [null, 0, -1, 1.5])
      expect(() =>
        validateChatWaitingConfiguration({
          ...c,
          queues: { ...c.queues, ativas: { ...c.queues.ativas, agentMinutes: value } },
        }),
      ).toThrow();
    expect(() =>
      validateChatWaitingConfiguration({
        ...c,
        queues: { ...c.queues, ativas: { ...c.queues.ativas, supervisionMinutes: 10 } },
      }),
    ).toThrow("supervisão");
  });
  it("requires the popup interval and at least one queue after activation", () => {
    const c = active();
    expect(() => validateChatWaitingConfiguration({ ...c, popupIntervalMinutes: null })).toThrow(
      "obrigatório",
    );
    expect(() =>
      validateChatWaitingConfiguration({ ...defaultChatWaitingConfiguration(), enabled: true }),
    ).toThrow("pelo menos uma");
  });
  it("uses canonical queue ids and rejects unrecognized fields", () => {
    const c = active();
    expect(() =>
      validateChatWaitingConfiguration({ ...c, queues: { ...c.queues, foo: c.queues.ativas } }),
    ).toThrow();
    expect(() => validateChatWaitingConfiguration({ ...c, tenantId: "other" })).toThrow();
  });
});
describe("waiting cycle derived from persisted public messages", () => {
  it("keeps the first unanswered message despite further inbound messages", () => {
    const first = fact("first", 0);
    expect(firstUnansweredMessage([fact("later", 5), first, fact("latest", 9)])).toBe(first);
  });
  it("does not clear waiting on an internal note or queued/failed send", () => {
    const first = fact("first", 0);
    for (const patch of [
      { direction: "SYSTEM" },
      { direction: "OUTBOUND", status: "QUEUED" },
      { direction: "OUTBOUND", status: "FAILED" },
      { direction: "OUTBOUND", type: "SYSTEM" },
    ])
      expect(firstUnansweredMessage([first, fact("not-a-response", 5, patch)])).toBe(first);
  });
  it("uses the effective send time, not the queue creation time", () => {
    const inbound = fact("customer", 5),
      reply = fact("reply", 0, { direction: "OUTBOUND", sentAt: date(10) });
    expect(firstUnansweredMessage([inbound, reply])).toBeNull();
  });
  it("accepts a public human/bot response and starts a new cycle only after it", () => {
    const after = fact("new-cycle", 11);
    for (const status of ["SENT", "DELIVERED", "READ"])
      expect(
        firstUnansweredMessage([
          fact("old", 0),
          fact("reply", 5, { direction: "OUTBOUND", status, sentAt: date(10) }),
          after,
        ]),
      ).toBe(after);
  });
  it("has an explicit timestamp fallback for legacy messages", () => {
    expect(
      effectivePublicResponseTime(
        fact("reply", 5, { direction: "OUTBOUND", providerAcceptedAt: date(8) }),
      ),
    ).toBe(date(8).getTime());
    expect(effectivePublicResponseTime(fact("legacy", 5, { direction: "OUTBOUND" }))).toBe(
      date(5).getTime(),
    );
  });
  it("resolves ties deterministically without restarting the cycle", () => {
    expect(firstUnansweredMessage([fact("b", 0), fact("a", 0)])?.id).toBe("a");
    expect(
      firstUnansweredMessage([fact("a", 0), fact("reply", 0, { direction: "OUTBOUND" })]),
    ).toBeNull();
  });
});
describe("waiting thresholds and popup cadence", () => {
  it("keeps the first level active when the supervision threshold is reached", () => {
    const c = active();
    expect(waitingStage(c, "ativas", date(0), date(9))).toBe("none");
    expect(waitingStage(c, "ativas", date(0), date(10))).toBe("agent");
    expect(waitingStage(c, "ativas", date(0), date(20))).toBe("supervision");
  });
  it("preserves elapsed time across queues and never cuts off waits older than one day", () => {
    const c = active();
    c.queues.fila = { enabled: true, agentMinutes: 5, supervisionMinutes: 15 };
    expect(waitingStage(c, "fila", date(0), date(16))).toBe("supervision");
    expect(waitingStage(c, "ativas", date(-4320), date(0))).toBe("supervision");
  });
  it("ignores disabled monitoring, disabled queues, closed/non-queue conversations and future dates", () => {
    const c = active();
    expect(waitingStage({ ...c, enabled: false }, "ativas", date(0), date(90))).toBe("none");
    expect(waitingStage(c, "leads", date(0), date(90))).toBe("none");
    expect(waitingStage(c, null, date(0), date(90))).toBe("none");
    expect(waitingStage(c, "ativas", date(10), date(0))).toBe("none");
  });
  it("allows the first popup then respects the configured interval across sessions/tabs", () => {
    expect(popupIntervalElapsed(null, null, 1, 30, date(0))).toBe(true);
    expect(popupIntervalElapsed(date(0), 1, 1, 30, date(29))).toBe(false);
    expect(popupIntervalElapsed(date(0), 1, 1, 30, date(30))).toBe(true);
    expect(popupIntervalElapsed(date(0), 1, 1, 15, date(15))).toBe(true);
  });
  it("reevaluates existing waits after a configuration revision without deleting checkpoints", () => {
    expect(popupIntervalElapsed(date(0), 1, 2, 30, date(1))).toBe(true);
    expect(popupIntervalElapsed(date(10), 1, 1, 30, date(0))).toBe(false);
  });
});
