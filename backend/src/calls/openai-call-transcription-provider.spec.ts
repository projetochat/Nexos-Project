import { afterEach, expect, it, vi } from "vitest";
import { OpenAiCallTranscriptionProvider } from "./openai-call-transcription-provider";
afterEach(() => vi.unstubAllGlobals());
const input = {
  body: new Uint8Array([1, 2]),
  mimeType: "audio/webm",
  language: "pt" as const,
  tenantId: "tenant",
  connectionId: "connection",
  model: "gpt-transcribe",
};
it("never decrypts or transmits audio when the scoped connection is unavailable", async () => {
  const db = { aiConnection: { findFirst: vi.fn().mockResolvedValue(null) } },
    credentials = { decrypt: vi.fn() },
    fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(
    new OpenAiCallTranscriptionProvider(db as never, credentials as never).transcribe(input),
  ).rejects.toThrow("indisponível");
  expect(credentials.decrypt).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(db.aiConnection.findFirst.mock.calls[0][0].where).toMatchObject({
    tenantId: "tenant",
    provider: "OPENAI",
    active: true,
    archivedAt: null,
  });
});
it("uses the fixed official audio endpoint and in-memory multipart payload", async () => {
  const db = {
      aiConnection: {
        findFirst: vi.fn().mockResolvedValue({ id: "connection", provider: "OPENAI" }),
      },
    },
    credentials = { decrypt: vi.fn().mockReturnValue("synthetic-test-key") };
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ text: "Texto simulado." }), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  expect(
    await new OpenAiCallTranscriptionProvider(db as never, credentials as never).transcribe(input),
  ).toEqual({ text: "Texto simulado.", model: "gpt-transcribe" });
  expect(fetch.mock.calls[0][0]).toBe("https://api.openai.com/v1/audio/transcriptions");
  expect(fetch.mock.calls[0][1].redirect).toBe("error");
  expect(fetch.mock.calls[0][1].body.get("model")).toBe("gpt-transcribe");
  expect(credentials.decrypt).toHaveBeenCalledWith(
    expect.anything(),
    "tenant",
    "connection",
    "OPENAI",
  );
});
