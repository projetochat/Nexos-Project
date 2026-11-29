import { afterEach, expect, it, vi } from "vitest";
import { CallTranscriptionService } from "./call-transcription.service";
const input = {
  sequence: 1,
  startMs: 0,
  endMs: 10,
  mimeType: "audio/webm",
  data: Buffer.from("audio").toString("base64"),
};
afterEach(() => vi.unstubAllGlobals());
it("reserves admission slots before asynchronous authorization and releases rejected slots", async () => {
  const releases: Array<() => void> = [];
  const calls = {
    withParticipant: vi.fn(
      () => new Promise((_resolve, reject) => releases.push(() => reject(new Error("denied")))),
    ),
  };
  const service = new CallTranscriptionService(
    {} as never,
    calls as never,
    {} as never,
    {} as never,
  );
  const pending = Array.from({ length: 4 }, () =>
    service.chunk("room", { token: "token" }, input).catch((e) => e),
  );
  await expect(service.chunk("room", { token: "token" }, input)).rejects.toThrow("ocupada");
  expect(calls.withParticipant).toHaveBeenCalledTimes(4);
  releases.splice(0).forEach((release) => release());
  await Promise.all(pending);
  const again = service.chunk("room", { token: "token" }, input).catch((e) => e);
  expect(calls.withParticipant).toHaveBeenCalledTimes(5);
  releases[0]();
  await again;
});
it("does not invoke a provider when consent changed while the chunk was queued", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([{ allowed: false }]),
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  const calls = {
    withParticipant: vi.fn().mockResolvedValue({
      tenantId: "tenant",
      role: "HOST",
      revision: 1,
      settings: { provider: "NATIVE", language: "pt" },
    }),
  };
  const service = new CallTranscriptionService(
    db as never,
    calls as never,
    {} as never,
    {} as never,
  );
  await service.chunk("room", { token: "token" }, input);
  await vi.waitFor(() => expect(db.$executeRaw).toHaveBeenCalled());
  expect(fetch).not.toHaveBeenCalled();
  expect(db.$executeRaw.mock.calls[0][0].join("")).toContain("status='FAILED'");
});
