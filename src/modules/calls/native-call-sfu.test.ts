import { afterEach, beforeEach, expect, it, vi } from "vitest";
const harness = vi.hoisted(() => ({
  room: null as object | null,
  publish: vi.fn(),
  disconnect: vi.fn(),
  unpublish: vi.fn(),
}));
vi.mock("livekit-client", () => ({
  RoomEvent: {
    TrackSubscribed: "track",
    TrackUnsubscribed: "untrack",
    ParticipantDisconnected: "left",
    ParticipantConnected: "join",
    Disconnected: "disconnect",
    TrackMuted: "mute",
    TrackUnmuted: "unmute",
  },
  Track: {
    Source: {
      Microphone: "microphone",
      Camera: "camera",
      ScreenShare: "screen_share",
      ScreenShareAudio: "screen_share_audio",
    },
  },
  Room: class {
    localParticipant = { publishTrack: harness.publish, unpublishTrack: harness.unpublish };
    constructor() {
      harness.room = this;
    }
    on() {
      return this;
    }
    connect = vi.fn().mockResolvedValue(undefined);
    disconnect = harness.disconnect;
  },
}));
import { NativeCallSfu } from "./native-call-sfu";
class Track {
  enabled = true;
  readyState = "live";
  children: Track[] = [];
  onended: null | (() => void) = null;
  constructor(readonly kind: string) {}
  clone() {
    const t = new Track(this.kind);
    t.enabled = this.enabled;
    this.children.push(t);
    return t;
  }
  stop = vi.fn(() => {
    this.readyState = "ended";
  });
}
const stream = (tracks: Track[]) =>
  ({
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((t) => t.kind === "audio"),
    getVideoTracks: () => tracks.filter((t) => t.kind === "video"),
  }) as unknown as MediaStream;
const publication = (track: Track) => ({
  track: { mediaStreamTrack: track, stop: () => track.stop() },
  isMuted: false,
});
beforeEach(() => {
  harness.publish.mockReset().mockImplementation(async (track) => {
    track.enabled = true;
    return publication(track);
  });
  harness.disconnect.mockReset().mockResolvedValue(undefined);
  harness.unpublish.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());
it("does not publish sources the participant disabled", async () => {
  const audio = new Track("audio"),
    video = new Track("video"),
    peer = new NativeCallSfu(vi.fn(), vi.fn(), vi.fn());
  await peer.connect("wss://own.invalid", "test-only", stream([audio, video]), {
    audio: false,
    video: false,
  });
  expect(harness.publish).not.toHaveBeenCalled();
  expect(audio.children).toHaveLength(0);
  expect(video.children).toHaveLength(0);
  peer.stop();
});
it("hard-stops an in-flight SDK clone when the participant mutes", async () => {
  const audio = new Track("audio");
  let release!: (value: unknown) => void;
  harness.publish.mockImplementation(
    (track) =>
      new Promise((resolve) => {
        release = () => {
          track.enabled = true;
          resolve(publication(track));
        };
      }),
  );
  const peer = new NativeCallSfu(vi.fn(), vi.fn(), vi.fn());
  const joining = peer.connect("wss://own.invalid", "test-only", stream([audio]));
  await vi.waitFor(() => expect(harness.publish).toHaveBeenCalledOnce());
  peer.syncState({ audio: false, video: false });
  const clone = audio.children[0];
  expect(clone.readyState).toBe("ended");
  release(undefined);
  await joining;
  expect(clone.readyState).toBe("ended");
  expect(audio.readyState).toBe("live");
  peer.stop();
});
it("disconnects and stops all SDK clones if entering fails after partial publication", async () => {
  const audio = new Track("audio"),
    video = new Track("video");
  let count = 0;
  harness.publish.mockImplementation(async (track) => {
    if (++count === 2) throw new Error("video failed");
    return publication(track);
  });
  const peer = new NativeCallSfu(vi.fn(), vi.fn(), vi.fn());
  await expect(
    peer.connect("wss://own.invalid", "test-only", stream([audio, video])),
  ).rejects.toThrow("video failed");
  expect(harness.disconnect).toHaveBeenCalled();
  expect(video.children.every((t) => t.readyState === "ended")).toBe(true);
  expect(audio.children.every((t) => t.readyState === "ended")).toBe(true);
});

it("restores the previous published source if device replacement fails", async () => {
  const original = new Track("audio"),
    replacement = new Track("audio"),
    peer = new NativeCallSfu(vi.fn(), vi.fn(), vi.fn());
  await peer.connect("wss://own.invalid", "test-only", stream([original]));
  harness.publish.mockRejectedValueOnce(new Error("replacement failed"));
  await expect(
    peer.replaceDevice("audio", replacement as unknown as MediaStreamTrack),
  ).rejects.toThrow("replacement failed");
  expect(original.readyState).toBe("live");
  expect(replacement.children.every((t) => t.readyState === "ended")).toBe(true);
  expect(original.children.at(-1)?.readyState).toBe("live");
  peer.stop();
});
it("stops a newly acquired screen immediately if ending while the previous screen unpublishes", async () => {
  const previous = new Track("video"),
    next = new Track("video"),
    capture = vi
      .fn()
      .mockResolvedValueOnce(stream([previous]))
      .mockResolvedValueOnce(stream([next]));
  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia: capture } });
  const peer = new NativeCallSfu(vi.fn(), vi.fn(), vi.fn());
  await peer.shareScreen();
  let release!: () => void;
  harness.unpublish.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const changing = peer.shareScreen();
  await vi.waitFor(() => expect(harness.unpublish).toHaveBeenCalledOnce());
  peer.stop();
  expect(next.readyState).toBe("ended");
  release();
  await changing;
  expect(harness.publish).toHaveBeenCalledTimes(1);
  expect(previous.readyState).toBe("ended");
});
