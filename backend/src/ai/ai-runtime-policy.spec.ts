import { expect, it } from "vitest";
import { mayGenerateAiReply } from "./ai-runtime-policy";
const base = {
  controller: "COPILOT",
  automaticSuspended: false,
  respondImmediately: false,
  lastProcessedMessageId: "human",
  idleAttemptMessageId: null,
  latestId: "customer",
  latestDirection: "INBOUND",
  idle: true,
  queue: "ativas",
};
it("allows a single idle follow-up and no second follow-up without a customer reply", () => {
  expect(
    mayGenerateAiReply({
      ...base,
      latestDirection: "OUTBOUND",
      latestId: "last-human",
      lastProcessedMessageId: null,
    }),
  ).toBe(true);
  expect(
    mayGenerateAiReply({
      ...base,
      latestDirection: "OUTBOUND",
      latestId: "ai-attempt",
      idleAttemptMessageId: "ai-attempt",
    }),
  ).toBe(false);
  expect(
    mayGenerateAiReply({ ...base, idleAttemptMessageId: "ai-attempt", latestId: "new-customer" }),
  ).toBe(true);
});
it("never acts in Stand By or after retake, and handles manual takeover without an idle wait", () => {
  expect(mayGenerateAiReply({ ...base, queue: "standby" })).toBe(false);
  expect(mayGenerateAiReply({ ...base, controller: "HUMAN" })).toBe(false);
  expect(mayGenerateAiReply({ ...base, controller: "HUMAN", automaticSuspended: true })).toBe(
    false,
  );
  // Explicit takeover can operate while future automatic takeover remains suspended.
  expect(mayGenerateAiReply({ ...base, automaticSuspended: true })).toBe(true);
  expect(
    mayGenerateAiReply({
      ...base,
      respondImmediately: true,
      latestDirection: "OUTBOUND",
      latestId: "last-human",
      lastProcessedMessageId: null,
      idle: false,
    }),
  ).toBe(true);
});
