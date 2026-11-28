import { afterEach, expect, it, vi } from "vitest";
import { AudioTranscriptionService } from "./audio-transcription.service";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("fences a failed old attempt without changing the original audio message", async () => {
  vi.stubEnv("TRIXUS_LOCAL_TRANSCRIBER_URL", "http://trixus-audio-transcriber/");
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([{ message_id: "audio" }]),
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  const messages = {
    get: vi
      .fn()
      .mockResolvedValue({ type: "audio", direction: "inbound", deleted_for_everyone: false }),
    downloadMedia: vi.fn().mockRejectedValue(new Error("download failed")),
  };
  const service = new AudioTranscriptionService(db as never, messages as never);
  expect(
    await service.start("conversation", "audio", { tenantId: "tenant" } as never),
  ).toMatchObject({ status: "processing" });
  await vi.waitFor(() => expect(db.$executeRaw).toHaveBeenCalledOnce());
  const statement = db.$executeRaw.mock.calls[0][0];
  expect(statement.strings.join("")).toContain("AND attempt_id=");
  const claim = db.$queryRaw.mock.calls[0][0];
  expect(statement.values.at(-1)).toBe(claim.values.at(-1));
  expect(messages.get).toHaveBeenCalledOnce();
});
it("does not transmit audio to an external transcriber", async () => {
  vi.stubEnv("TRIXUS_LOCAL_TRANSCRIBER_URL", "https://external.example/");
  const messages = {
    get: vi.fn().mockResolvedValue({ type: "audio", direction: "inbound" }),
    downloadMedia: vi.fn(),
  };
  const service = new AudioTranscriptionService({} as never, messages as never);
  await expect(
    service.start("conversation", "audio", { tenantId: "tenant" } as never),
  ).rejects.toThrow("inválida");
  expect(messages.downloadMedia).not.toHaveBeenCalled();
});
