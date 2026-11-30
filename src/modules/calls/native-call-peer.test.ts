import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeCallPeer } from "./native-call-peer";
function fixture(role: "HOST" | "GUEST" = "HOST", mode: "AUDIO" | "VIDEO" = "VIDEO") {
  const track = { kind: "audio", enabled: true, stop: vi.fn() };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
    getVideoTracks: () => [],
  } as unknown as MediaStream;
  const connection = {
    createDataChannel: vi.fn(() => ({ readyState: "closed", close: vi.fn() })),
    addTrack: vi.fn(() => ({ replaceTrack: vi.fn() })),
    addTransceiver: vi.fn(() => ({ sender: { replaceTrack: vi.fn() } })),
    createOffer: vi.fn(async () => ({ type: "offer", sdp: "v=0" })),
    setLocalDescription: vi.fn(),
    setRemoteDescription: vi.fn(async () => {
      connection.remoteDescription = {} as RTCSessionDescription;
    }),
    remoteDescription: null as RTCSessionDescription | null,
    addIceCandidate: vi.fn(),
    createAnswer: vi.fn(async () => ({ type: "answer", sdp: "v=0" })),
    close: vi.fn(),
    getSenders: () => [],
  };
  vi.stubGlobal(
    "RTCPeerConnection",
    class {
      constructor() {
        return connection;
      }
    },
  );
  vi.stubGlobal("MediaStream", class {});
  const send = vi.fn(async () => {}),
    peer = new NativeCallPeer(role, stream, [], send, vi.fn(), vi.fn(), vi.fn(), mode);
  return { peer, send, connection, track };
}
afterEach(() => vi.unstubAllGlobals());
describe("native media lifecycle", () => {
  it("creates only one host offer", async () => {
    const f = fixture();
    await f.peer.offer();
    await f.peer.offer();
    expect(f.send).toHaveBeenCalledTimes(1);
  });
  it("buffers ICE until the remote description exists", async () => {
    const f = fixture("GUEST");
    await f.peer.receive({ type: "candidate", candidate: "candidate:x" });
    expect(f.connection.addIceCandidate).not.toHaveBeenCalled();
    await f.peer.receive({ type: "offer", sdp: "v=0" });
    expect(f.connection.addIceCandidate).toHaveBeenCalledTimes(1);
    expect(f.send).toHaveBeenCalledWith({ type: "answer", sdp: "v=0" });
  });
  it("releases devices and closes the peer exactly once", () => {
    const f = fixture();
    f.peer.stop();
    f.peer.stop();
    expect(f.track.stop).toHaveBeenCalledTimes(1);
    expect(f.connection.close).toHaveBeenCalledTimes(1);
  });
  it("does not allow a guest to originate an offer", async () => {
    const f = fixture("GUEST");
    await f.peer.offer();
    expect(f.send).not.toHaveBeenCalled();
    await expect(f.peer.receive({ type: "answer", sdp: "v=0" })).rejects.toThrow();
  });
});

it.each(["HOST", "GUEST"] as const)(
  "lets %s explicitly share a screen in an audio call",
  async (role) => {
    const f = fixture(role, "AUDIO");
    const track = {
      kind: "video",
      enabled: true,
      readyState: "live",
      stop: vi.fn(),
      onended: null,
    };
    const screen = { getTracks: () => [track], getVideoTracks: () => [track] };
    const getDisplayMedia = vi.fn().mockResolvedValue(screen);
    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(f.connection.addTransceiver).toHaveBeenCalledWith("video", { direction: "sendrecv" });
    await f.peer.shareScreen();
    expect(getDisplayMedia).toHaveBeenCalledWith({
      video: { displaySurface: "monitor" },
      audio: false,
    });
    const sender = f.connection.addTransceiver.mock.results[0].value.sender;
    expect(sender.replaceTrack).toHaveBeenCalledWith(track);
    f.peer.stop();
    expect(track.stop).toHaveBeenCalledOnce();
  },
);
