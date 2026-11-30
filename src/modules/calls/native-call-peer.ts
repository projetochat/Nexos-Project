import { screenShareOptions } from "./screen-share-options";
/** Two-party media transport. Admission and signaling stay in the TRIXUS API. */
export type CallSignal = RTCSessionDescriptionInit | ({ type: "candidate" } & RTCIceCandidateInit);
export class NativeCallPeer {
  readonly connection: RTCPeerConnection;
  private pending: RTCIceCandidateInit[] = [];
  private stopped = false;
  private screen?: MediaStream;
  private camera?: MediaStreamTrack;
  private offered = false;
  private readonly mediaState: RTCDataChannel;
  private readonly senders = new Map<string, RTCRtpSender>();
  constructor(
    readonly role: "HOST" | "GUEST",
    readonly local: MediaStream,
    iceServers: RTCIceServer[],
    private readonly send: (signal: CallSignal) => Promise<void>,
    remote: (stream: MediaStream) => void,
    state: (state: RTCPeerConnectionState) => void,
    private readonly failure: (error: unknown) => void,
    _mode: "AUDIO" | "VIDEO" = "VIDEO",
    remoteState: (value: { audio: boolean; video: boolean }) => void = () => {},
  ) {
    this.connection = new RTCPeerConnection({ iceServers });
    for (const track of local.getTracks())
      this.senders.set(track.kind, this.connection.addTrack(track, local));
    for (const kind of ["audio", "video"])
      if (!this.senders.has(kind))
        this.senders.set(
          kind,
          this.connection.addTransceiver(kind, { direction: "sendrecv" }).sender,
        );
    this.camera = local.getVideoTracks()[0];
    this.mediaState = this.connection.createDataChannel("trixus-media-state", {
      negotiated: true,
      id: 0,
      ordered: true,
    });
    this.mediaState.onopen = () => this.publishState();
    this.mediaState.onmessage = (event) => {
      if (typeof event.data !== "string" || event.data.length > 100) return;
      try {
        const value = JSON.parse(event.data);
        if (
          value &&
          typeof value.audio === "boolean" &&
          typeof value.video === "boolean" &&
          Object.keys(value).length === 2
        )
          remoteState({ audio: value.audio, video: value.video });
      } catch {
        /* Preserve the existing fallback when this operation fails. */
      }
    };
    const incoming = new MediaStream();
    this.connection.ontrack = (event) => {
      if (!incoming.getTracks().some((t) => t.id === event.track.id))
        incoming.addTrack(event.track);
      remote(incoming);
    };
    this.connection.onicecandidate = (event) => {
      if (event.candidate && !this.stopped)
        void this.send({ type: "candidate", ...event.candidate.toJSON() }).catch(failure);
    };
    this.connection.onconnectionstatechange = () => state(this.connection.connectionState);
  }
  async offer() {
    if (this.role !== "HOST" || this.offered || this.stopped) return;
    this.offered = true;
    const offer = await this.connection.createOffer();
    await this.connection.setLocalDescription(offer);
    await this.send({ type: "offer", sdp: offer.sdp });
  }
  async receive(signal: CallSignal) {
    if (this.stopped) return;
    if (signal.type === "candidate") {
      const { type: _, ...candidate } = signal;
      if (this.connection.remoteDescription) await this.connection.addIceCandidate(candidate);
      else this.pending.push(candidate);
      return;
    }
    if (
      (signal.type === "offer" && this.role !== "GUEST") ||
      (signal.type === "answer" && this.role !== "HOST")
    )
      throw new Error("Sinal de participante inválido.");
    await this.connection.setRemoteDescription(signal as RTCSessionDescriptionInit);
    for (const candidate of this.pending.splice(0))
      await this.connection.addIceCandidate(candidate);
    if (signal.type === "offer") {
      const answer = await this.connection.createAnswer();
      await this.connection.setLocalDescription(answer);
      await this.send({ type: "answer", sdp: answer.sdp });
    }
  }
  async replaceDevice(kind: "audio" | "video", track: MediaStreamTrack) {
    if (this.stopped) {
      track.stop();
      return;
    }
    const sender = this.senders.get(kind);
    if (!sender) throw new Error("Dispositivo não negociado para esta chamada.");
    await sender.replaceTrack(track);
    if (kind === "video") this.camera = track;
    this.publishState();
  }
  publishState() {
    if (this.stopped || this.mediaState?.readyState !== "open") return;
    try {
      this.mediaState.send(
        JSON.stringify({
          audio: this.local.getAudioTracks().some((t) => t.enabled && t.readyState !== "ended"),
          video:
            !!this.screen?.getVideoTracks().some((t) => t.enabled && t.readyState !== "ended") ||
            this.local.getVideoTracks().some((t) => t.enabled && t.readyState !== "ended"),
        }),
      );
    } catch {
      /* Preserve the existing fallback when this operation fails. */
    }
  }
  mute(muted: boolean) {
    for (const track of this.local.getAudioTracks()) track.enabled = !muted;
    this.publishState();
  }
  video(enabled: boolean) {
    for (const track of this.local.getVideoTracks()) track.enabled = enabled;
    this.publishState();
  }
  async shareScreen(prepared?: MediaStream) {
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw new Error("Compartilhamento de tela indisponível neste navegador.");
    const sender = this.senders.get("video");
    if (!sender) throw new Error("Compartilhamento de tela indisponível nesta chamada.");
    const screen = prepared ?? (await navigator.mediaDevices.getDisplayMedia(screenShareOptions));
    if (this.stopped) {
      screen.getTracks().forEach((t) => t.stop());
      return;
    }
    this.screen?.getTracks().forEach((t) => t.stop());
    this.screen = screen;
    const track = screen.getVideoTracks()[0];
    try {
      await sender.replaceTrack(track);
    } catch (error) {
      screen.getTracks().forEach((t) => t.stop());
      throw error;
    }
    this.publishState();
    track.onended = () => {
      if (!this.stopped) {
        void sender
          .replaceTrack(this.camera ?? null)
          .then(() => this.publishState())
          .catch(this.failure);
      }
    };
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.connection.onicecandidate = null;
    this.connection.ontrack = null;
    this.connection.onconnectionstatechange = null;
    this.screen?.getTracks().forEach((t) => t.stop());
    this.local.getTracks().forEach((t) => t.stop());
    this.mediaState.onopen = null;
    this.mediaState.onmessage = null;
    this.mediaState.close();
    this.connection.close();
    this.pending = [];
  }
}
