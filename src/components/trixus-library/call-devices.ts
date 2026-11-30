export type CallDeviceKind = "audio" | "video";
export type CallDeviceState = "unprepared" | "ready" | "off" | "denied" | "unavailable";
/** Owns only this participant's tracks; missing devices still permit a receiving-only call. */
export class CallDevices {
  readonly stream = new MediaStream();
  readonly state: Record<CallDeviceKind, CallDeviceState> = {
    audio: "unprepared",
    video: "unprepared",
  };
  readonly errors: Partial<Record<CallDeviceKind, string>> = {};
  private readonly commits: Record<CallDeviceKind, Promise<void>> = {
    audio: Promise.resolve(),
    video: Promise.resolve(),
  };
  private readonly pending = new Set<MediaStream>();
  private closed = false;
  private readonly intent = { audio: true, video: true };
  private readonly generation = { audio: 0, video: 0 };
  constructor(
    private readonly changed: () => void,
    private readonly replace: (
      kind: CallDeviceKind,
      track: MediaStreamTrack,
    ) => Promise<void> = async () => {},
  ) {}
  async select(kind: CallDeviceKind, deviceId = "") {
    if (this.closed) return;
    const generation = ++this.generation[kind];
    try {
      const constraints = deviceId ? { deviceId: { exact: deviceId } } : true;
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: kind === "audio" ? constraints : false,
        video: kind === "video" ? constraints : false,
      });
      const track = acquired.getTracks().find((t) => t.kind === kind);
      if (this.closed || generation !== this.generation[kind] || !track) {
        acquired.getTracks().forEach((t) => t.stop());
        return;
      }
      this.pending.add(acquired);
      const previous = this.commits[kind];
      let release!: () => void;
      this.commits[kind] = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        if (this.closed || generation !== this.generation[kind]) {
          acquired.getTracks().forEach((t) => t.stop());
          return;
        }
        track.enabled = this.intent[kind];
        try {
          await this.replace(kind, track);
        } catch (error) {
          acquired.getTracks().forEach((t) => t.stop());
          throw error;
        }
        if (this.closed) {
          acquired.getTracks().forEach((t) => t.stop());
          return;
        }
        track.enabled = this.intent[kind];
        for (const old of this.stream.getTracks().filter((t) => t.kind === kind)) {
          this.stream.removeTrack(old);
          old.onended = null;
          old.stop();
        }
        this.stream.addTrack(track);
        delete this.errors[kind];
        this.state[kind] = this.intent[kind] ? "ready" : "off";
        track.onended = () => {
          if (this.closed) return;
          this.state[kind] = "unavailable";
          this.changed();
        };
        this.changed();
      } finally {
        this.pending.delete(acquired);
        release();
      }
    } catch (error) {
      if (this.closed || generation !== this.generation[kind]) return;
      const existing = this.stream
        .getTracks()
        .find((t) => t.kind === kind && t.readyState !== "ended");
      this.errors[kind] = "Não foi possível acessar o dispositivo selecionado.";
      if (existing) {
        this.state[kind] = existing.enabled ? "ready" : "off";
        this.changed();
        return;
      }
      this.state[kind] =
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "denied"
          : "unavailable";
      this.changed();
    }
  }
  async prepare(video: boolean, microphone = "", camera = "") {
    if (this.intent.audio && !this.stream.getAudioTracks().some((t) => t.readyState !== "ended"))
      await this.select("audio", microphone);
    if (
      video &&
      this.intent.video &&
      !this.stream.getVideoTracks().some((t) => t.readyState !== "ended")
    )
      await this.select("video", camera);
  }
  active(kind: CallDeviceKind) {
    return (
      !this.closed &&
      this.stream
        .getTracks()
        .some((track) => track.kind === kind && track.readyState === "live" && track.enabled)
    );
  }
  async toggleAvailable(kind: CallDeviceKind, deviceId = "") {
    const enable = !this.active(kind);
    this.setEnabled(kind, enable);
    if (
      enable &&
      !this.stream.getTracks().some((track) => track.kind === kind && track.readyState === "live")
    )
      await this.select(kind, deviceId);
  }
  enabled(kind: CallDeviceKind) {
    return this.intent[kind];
  }
  setEnabled(kind: CallDeviceKind, enabled: boolean) {
    this.intent[kind] = enabled;
    for (const stream of this.pending)
      for (const track of stream.getTracks()) if (track.kind === kind) track.enabled = enabled;
    const tracks = this.stream
      .getTracks()
      .filter((t) => t.kind === kind && t.readyState !== "ended");
    for (const track of tracks) track.enabled = enabled;
    if (tracks.length) this.state[kind] = enabled ? "ready" : "off";
    else this.state[kind] = enabled ? "unprepared" : "off";
    this.changed();
  }
  toggle(kind: CallDeviceKind) {
    this.setEnabled(kind, !this.intent[kind]);
    return true;
  }
  stop() {
    if (this.closed) return;
    this.closed = true;
    for (const stream of this.pending) for (const track of stream.getTracks()) track.stop();
    this.pending.clear();
    for (const track of this.stream.getTracks()) {
      track.onended = null;
      track.stop();
    }
    this.state.audio = "off";
    this.state.video = "off";
  }
}
