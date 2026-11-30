import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CallDevices } from "./call-devices";
class Stream {
  constructor(private tracks: Array<{ kind: string }> = []) {}
  getTracks() {
    return [...this.tracks];
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === "audio");
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === "video");
  }
  addTrack(t: { kind: string }) {
    this.tracks.push(t);
  }
  removeTrack(t: { kind: string }) {
    this.tracks = this.tracks.filter((x) => x !== t);
  }
}
beforeEach(() => vi.stubGlobal("MediaStream", Stream));
afterEach(() => vi.unstubAllGlobals());
it("permits a receiving-only participant when both devices are unavailable", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new Error("no device")) },
  });
  const d = new CallDevices(vi.fn());
  await d.prepare(true);
  expect(d.stream.getTracks()).toHaveLength(0);
  expect(d.state).toEqual({ audio: "unavailable", video: "unavailable" });
});
it("replaces only this participant device and preserves the old device if replacement fails", async () => {
  const old = { kind: "audio", readyState: "live", enabled: true, onended: null, stop: vi.fn() },
    next = { ...old, stop: vi.fn() };
  const getUserMedia = vi
    .fn()
    .mockResolvedValueOnce(new Stream([old]))
    .mockResolvedValueOnce(new Stream([next]));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const replace = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("replacement failed")),
    d = new CallDevices(vi.fn(), replace);
  await d.select("audio");
  await d.select("audio", "other");
  expect(d.stream.getTracks()).toEqual([old]);
  expect(old.stop).not.toHaveBeenCalled();
  expect(next.stop).toHaveBeenCalledOnce();
  expect(d.state.audio).toBe("ready");
  d.toggle("audio");
  expect(old.enabled).toBe(false);
  d.stop();
  d.stop();
  expect(old.stop).toHaveBeenCalledOnce();
});
it("keeps a replacement muted before attaching it and stops pending acquisition on disposal", async () => {
  const track = { kind: "audio", readyState: "live", enabled: true, onended: null, stop: vi.fn() };
  let release!: () => void;
  const replaced = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(new Stream([track])) },
  });
  const replace = vi.fn(async (_kind, received) => {
    expect(received.enabled).toBe(false);
    await replaced;
  });
  const d = new CallDevices(vi.fn(), replace);
  d.setEnabled("audio", false);
  const selected = d.select("audio");
  await Promise.resolve();
  await Promise.resolve();
  d.stop();
  expect(track.stop).toHaveBeenCalled();
  release();
  await selected;
  expect(d.stream.getTracks()).toHaveLength(0);
});

it("applies mute immediately while a replacement is awaiting attachment", async () => {
  const track = { kind: "audio", readyState: "live", enabled: true, onended: null, stop: vi.fn() };
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(new Stream([track])) },
  });
  const d = new CallDevices(vi.fn(), async () => wait);
  const selected = d.select("audio");
  await Promise.resolve();
  await Promise.resolve();
  d.setEnabled("audio", false);
  expect(track.enabled).toBe(false);
  release();
  await selected;
  expect(track.enabled).toBe(false);
  expect(d.state.audio).toBe("off");
});
it("opens an unprepared camera on the first click and reports only live enabled video as active", async () => {
  const track = { kind: "video", readyState: "live", enabled: true, onended: null, stop: vi.fn() };
  const getUserMedia = vi.fn().mockResolvedValue(new Stream([track]));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const d = new CallDevices(vi.fn());
  expect(d.active("video")).toBe(false);
  await d.toggleAvailable("video", "camera-usb");
  expect(getUserMedia).toHaveBeenCalledWith({
    audio: false,
    video: { deviceId: { exact: "camera-usb" } },
  });
  expect(d.active("video")).toBe(true);
  await d.toggleAvailable("video");
  expect(d.active("video")).toBe(false);
  await d.toggleAvailable("video");
  expect(d.active("video")).toBe(true);
  expect(getUserMedia).toHaveBeenCalledOnce();
  d.stop();
  expect(d.active("video")).toBe(false);
});
it("does not present an unavailable camera as active after acquisition fails", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new Error("no camera")) },
  });
  const d = new CallDevices(vi.fn());
  await d.toggleAvailable("video");
  expect(d.active("video")).toBe(false);
  expect(d.state.video).toBe("unavailable");
});
