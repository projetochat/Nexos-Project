// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import {
  automaticAudioTranscriptionEnabled,
  setAutomaticAudioTranscription,
  queueAutomaticAudioTranscription,
} from "./automatic-audio-transcription";
beforeEach(() => localStorage.clear());
it("starts disabled and persists independently for each user", () => {
  expect(automaticAudioTranscriptionEnabled("a")).toBe(false);
  setAutomaticAudioTranscription("a", true);
  expect(automaticAudioTranscriptionEnabled("a")).toBe(true);
  expect(automaticAudioTranscriptionEnabled("b")).toBe(false);
  setAutomaticAudioTranscription("a", false);
  expect(automaticAudioTranscriptionEnabled("a")).toBe(false);
});
it("coalesces the same message and continues after a failed request", async () => {
  const work = vi.fn(async () => "ready");
  const a = queueAutomaticAudioTranscription("same", work);
  const b = queueAutomaticAudioTranscription("same", work);
  expect(a).toBe(b);
  await expect(a).resolves.toBe("ready");
  expect(work).toHaveBeenCalledTimes(1);
  await expect(
    queueAutomaticAudioTranscription("failed", async () => {
      throw Error("offline");
    }),
  ).rejects.toThrow("offline");
  await expect(queueAutomaticAudioTranscription("next", async () => "ready")).resolves.toBe(
    "ready",
  );
});
