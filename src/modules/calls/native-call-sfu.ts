import { screenShareOptions } from "./screen-share-options";
import {
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
  type RemoteParticipant,
  type RemoteTrack,
} from "livekit-client";
/** Self-hosted media only. Admission, identities and short-lived grants belong to TRIXUS. */
export class NativeCallSfu {
  readonly room = new Room({
    adaptiveStream: false,
    dynacast: false,
    publishDefaults: {
      simulcast: false,
      videoEncoding: { maxBitrate: 600000, maxFramerate: 20 },
      screenShareEncoding: { maxBitrate: 1500000, maxFramerate: 10 },
    },
  });
  private stopped = false;
  private screen?: MediaStream;
  private readonly pendingScreens = new Set<MediaStream>();
  private readonly intent = { audio: true, video: true };
  private readonly original = new Map<"audio" | "video", MediaStreamTrack>();
  private readonly pending = new Map<MediaStreamTrack, "audio" | "video">();
  private readonly work = { audio: Promise.resolve(), video: Promise.resolve() };
  private readonly local = new Map<"audio" | "video", LocalTrackPublication>();
  private readonly remote = new Map<string, MediaStream>();
  constructor(
    private readonly media: (
      id: string,
      name: string,
      stream: MediaStream | null,
      screen: boolean,
    ) => void,
    private readonly changed: () => void,
    private readonly failure: (error: unknown) => void,
  ) {
    this.room.on(
      RoomEvent.TrackSubscribed,
      (track: RemoteTrack, publication, participant: RemoteParticipant) => {
        const screen =
          publication.source === Track.Source.ScreenShare ||
          publication.source === Track.Source.ScreenShareAudio;
        const key = participant.identity + (screen ? ":screen" : ":media");
        const stream = this.remote.get(key) ?? new MediaStream();
        if (!stream.getTracks().some((t) => t.id === track.mediaStreamTrack.id))
          stream.addTrack(track.mediaStreamTrack);
        this.remote.set(key, stream);
        this.media(participant.identity, participant.name || "Participante", stream, screen);
      },
    );
    this.room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      const screen =
        publication.source === Track.Source.ScreenShare ||
        publication.source === Track.Source.ScreenShareAudio;
      const key = participant.identity + (screen ? ":screen" : ":media"),
        stream = this.remote.get(key);
      if (stream) {
        stream.removeTrack(track.mediaStreamTrack);
        this.media(
          participant.identity,
          participant.name || "Participante",
          stream.getTracks().length ? stream : null,
          screen,
        );
      }
    });
    this.room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      for (const screen of [false, true]) {
        this.remote.delete(participant.identity + (screen ? ":screen" : ":media"));
        this.media(participant.identity, participant.name || "Participante", null, screen);
      }
      this.changed();
    });
    for (const event of [RoomEvent.TrackMuted, RoomEvent.TrackUnmuted] as const)
      this.room.on(event, (publication, participant) => {
        const track = publication.track?.mediaStreamTrack;
        if (!track || participant.isLocal) return;
        const screen =
            publication.source === Track.Source.ScreenShare ||
            publication.source === Track.Source.ScreenShareAudio,
          key = participant.identity + (screen ? ":screen" : ":media"),
          stream = this.remote.get(key);
        if (!stream) return;
        if (publication.isMuted) stream.removeTrack(track);
        else if (!stream.getTracks().some((t) => t.id === track.id)) stream.addTrack(track);
        this.media(
          participant.identity,
          participant.name || "Participante",
          stream.getTracks().length ? stream : null,
          screen,
        );
      });
    this.room.on(RoomEvent.ParticipantConnected, () => this.changed());
    this.room.on(RoomEvent.Disconnected, () => {
      if (!this.stopped) this.failure(new Error("A conexão da chamada foi encerrada."));
    });
  }
  async connect(
    endpoint: string,
    token: string,
    stream: MediaStream,
    intent: { audio: boolean; video: boolean } = { audio: true, video: true },
  ) {
    this.intent.audio = intent.audio;
    this.intent.video = intent.video;
    try {
      await this.room.connect(endpoint, token, { autoSubscribe: true });
      if (this.stopped) {
        await this.room.disconnect(true);
        return;
      }
      for (const track of stream.getTracks()) {
        if (this.stopped) break;
        await this.replaceDevice(track.kind as "audio" | "video", track);
      }
      this.changed();
    } catch (error) {
      this.stop();
      throw error;
    }
  }
  private serialize(kind: "audio" | "video", fn: () => Promise<void>) {
    const result = this.work[kind].catch(() => {}).then(fn);
    this.work[kind] = result.catch(() => {});
    return result;
  }
  private async publish(kind: "audio" | "video", track: MediaStreamTrack) {
    // Only a disposable clone is exposed to SDK mutations. Mute hard-stops it, which cannot be undone by a late SDK unmute.
    const clone = track.clone();
    this.pending.set(clone, kind);
    try {
      if (this.stopped || !this.intent[kind]) {
        clone.stop();
        return;
      }
      const publication = await this.room.localParticipant.publishTrack(clone, {
        source: kind === "audio" ? Track.Source.Microphone : Track.Source.Camera,
      });
      if (this.stopped || !this.intent[kind] || clone.readyState === "ended") {
        clone.stop();
        await this.room.localParticipant.unpublishTrack(publication.track!, false);
        return;
      }
      this.local.set(kind, publication);
    } catch (error) {
      clone.stop();
      throw error;
    } finally {
      this.pending.delete(clone);
    }
  }
  async replaceDevice(kind: "audio" | "video", track: MediaStreamTrack) {
    return this.serialize(kind, async () => {
      if (this.stopped) return;
      const previous = this.original.get(kind),
        old = this.local.get(kind);
      this.original.set(kind, track);
      try {
        if (old?.track) {
          old.track.stop();
          await this.room.localParticipant.unpublishTrack(old.track, false);
          this.local.delete(kind);
        }
        if (this.intent[kind]) await this.publish(kind, track);
        old?.track?.stop();
      } catch (error) {
        this.original.set(kind, previous ?? track);
        if (previous && this.intent[kind] && !this.stopped) {
          try {
            await this.publish(kind, previous);
          } catch {
            this.failure(new Error("Não foi possível restaurar o dispositivo anterior."));
          }
        }
        old?.track?.stop();
        throw error;
      }
    });
  }
  get sharingScreen() {
    return !!this.screen?.getVideoTracks().some((t) => t.readyState === "live");
  }
  syncState(intent: { audio: boolean; video: boolean }) {
    for (const kind of ["audio", "video"] as const) {
      this.intent[kind] = intent[kind];
      if (!intent[kind]) {
        this.local.get(kind)?.track?.stop();
        for (const [track, trackKind] of this.pending) if (trackKind === kind) track.stop();
      }
      void this.serialize(kind, async () => {
        if (this.stopped) return;
        const publication = this.local.get(kind);
        if (!this.intent[kind]) {
          if (publication?.track)
            await this.room.localParticipant.unpublishTrack(publication.track, false);
          this.local.delete(kind);
          return;
        }
        if (!publication?.track || publication.track.mediaStreamTrack.readyState === "ended") {
          if (publication?.track)
            await this.room.localParticipant.unpublishTrack(publication.track, false);
          this.local.delete(kind);
          const track = this.original.get(kind);
          if (track && track.readyState === "live") await this.publish(kind, track);
        }
      }).catch(this.failure);
    }
  }
  async shareScreen(prepared?: MediaStream) {
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw new Error("Compartilhamento de tela indisponível neste navegador.");
    const acquired = prepared ?? (await navigator.mediaDevices.getDisplayMedia(screenShareOptions));
    if (this.stopped) {
      acquired.getTracks().forEach((t) => t.stop());
      return;
    }
    this.pendingScreens.add(acquired);
    await this.stopScreen();
    if (this.stopped) {
      acquired.getTracks().forEach((t) => t.stop());
      this.pendingScreens.delete(acquired);
      return;
    }
    this.screen = acquired;
    this.pendingScreens.delete(acquired);
    try {
      for (const track of acquired.getVideoTracks()) {
        await this.room.localParticipant.publishTrack(track, { source: Track.Source.ScreenShare });
        track.onended = () => void this.stopScreen().catch(this.failure);
      }
      this.changed();
    } catch (error) {
      acquired.getTracks().forEach((t) => t.stop());
      this.screen = undefined;
      throw error;
    }
  }
  async stopScreen() {
    const screen = this.screen;
    this.screen = undefined;
    if (!screen) return;
    for (const track of screen.getTracks()) {
      track.onended = null;
      track.stop();
      await this.room.localParticipant.unpublishTrack(track, false);
    }
    this.changed();
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    for (const stream of this.pendingScreens) for (const track of stream.getTracks()) track.stop();
    this.pendingScreens.clear();
    for (const track of this.screen?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    this.screen = undefined;
    for (const publication of this.local.values()) publication.track?.stop();
    void this.room.disconnect(true).catch(() => {});
    for (const track of this.pending.keys()) track.stop();
    this.pending.clear();
    this.remote.clear();
    this.local.clear();
  }
}
