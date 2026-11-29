import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NativeCallCapture } from "./native-call-capture";
class Recorder {
  static isTypeSupported() {
    return true;
  }
  state = "inactive";
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: (event: Event) => void;
  onerror?: () => void;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio"]) });
    this.onstop?.(new Event("stop"));
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal(
    "MediaStream",
    class {
      constructor(public tracks: unknown[]) {}
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
describe("call transcription capture isolation", () => {
  it("flushes a final independent chunk without stopping call tracks", async () => {
    const track = { stop: vi.fn() },
      upload = vi.fn(async (_chunk: unknown) => {});
    const capture = new NativeCallCapture(
      { getAudioTracks: () => [track] } as unknown as MediaStream,
      Date.now(),
      1,
      upload,
      vi.fn(),
    );
    capture.start();
    await vi.advanceTimersByTimeAsync(1000);
    await capture.stop();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toMatchObject({ sequence: 1, startMs: 0, endMs: 1000 });
    expect(track.stop).not.toHaveBeenCalled();
  });
  it("discards an unsubmitted slice immediately on withdrawal", async () => {
    const upload = vi.fn(async () => {}),
      capture = new NativeCallCapture(
        { getAudioTracks: () => [] } as unknown as MediaStream,
        Date.now(),
        1,
        upload,
        vi.fn(),
      );
    capture.start();
    await vi.advanceTimersByTimeAsync(1000);
    await capture.stop(false);
    await vi.advanceTimersByTimeAsync(20000);
    expect(upload).not.toHaveBeenCalled();
  });
  it("bounds pending slices when uploads stall", async () => {
    let release!: () => void;
    const upload = vi.fn(
        () =>
          new Promise<void>((r) => {
            release = r;
          }),
      ),
      failure = vi.fn();
    const capture = new NativeCallCapture(
      { getAudioTracks: () => [] } as unknown as MediaStream,
      Date.now(),
      1,
      upload,
      failure,
    );
    capture.start();
    await vi.advanceTimersByTimeAsync(31000);
    await settle();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(failure).toHaveBeenCalled();
    const stopped = capture.stop(false);
    release();
    await stopped;
    expect(upload).toHaveBeenCalledTimes(1);
  });
});
