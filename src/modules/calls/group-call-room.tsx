import { CallParticipantAvatar } from "./call-participant-avatar";
import { NativeCallTranscription } from "./native-call-transcription";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Mic, MicOff, Video, VideoOff, MonitorUp, PhoneOff, Volume2, VolumeX } from "lucide-react";
import { Button, CallDevices, Field, Input, Select, LogoMark } from "@/components/trixus-library";
import { groupCallTransport, type GroupCallState } from "./group-call-api";
import { NativeCallSfu } from "./native-call-sfu";
import { prepareCallInvitation } from "./native-call-context";
type Tile = { id: string; name: string; stream?: MediaStream; screen: boolean };
function MediaTile({
  tile,
  muted,
  local = false,
  logoUrl,
  output,
  onOutputError,
}: {
  tile: Tile;
  muted: boolean;
  local?: boolean;
  logoUrl?: string | null;
  output: string;
  onOutputError: (message: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) video.current.srcObject = tile.stream ?? null;
  }, [tile.stream]);
  useEffect(() => {
    const element = video.current as
      | (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (!local && element?.setSinkId)
      void element
        .setSinkId(output)
        .catch(() => onOutputError("Não foi possível selecionar a saída de áudio."));
  }, [output, local, onOutputError]);
  return (
    <div
      className={`relative min-h-36 overflow-hidden rounded-xl bg-surface-2 ${local ? "order-last" : "order-first"}`}
    >
      <div className="absolute inset-0 flex items-center justify-center">
        <CallParticipantAvatar name={tile.name} src={logoUrl} />
      </div>
      <video
        ref={video}
        autoPlay
        playsInline
        muted={local || muted}
        className={`relative aspect-video w-full object-contain ${tile.stream?.getVideoTracks().some((t) => t.enabled && t.readyState === "live") ? "" : "opacity-0"}`}
      />
      <p className="relative bg-surface-1 px-2 py-1 text-xs">
        {tile.name}
        {tile.screen ? " — Tela" : ""}
        {local ? " (você)" : ""}
      </p>
    </div>
  );
}
/** Each participant publishes only their own tracks to the self-hosted SFU. */
export function GroupCallRoomView({
  id,
  guestToken,
  onToken,
  onEnd,
  endRef,
  details,
  onInProgress,
  contactAvatarUrl,
}: {
  contactAvatarUrl?: string | null;
  onInProgress?: (active: boolean) => void;
  details?: ReactNode;
  id: string;
  guestToken?: () => string;
  onToken?: (token: string) => void;
  onEnd?: () => void;
  endRef?: RefObject<() => Promise<void>>;
}) {
  const flush = useRef<() => Promise<void>>(async () => {}),
    finalWork = useRef<Promise<void>>(Promise.resolve()),
    notified = useRef(false);
  const api = useRef(groupCallTransport(id, guestToken)).current,
    devices = useRef<CallDevices | undefined>(undefined),
    media = useRef<NativeCallSfu | undefined>(undefined),
    alive = useRef(true),
    closed = useRef(false),
    busyRef = useRef(false),
    joinedRef = useRef(false),
    requestToken = useRef("");
  const [room, setRoom] = useState<GroupCallState>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [joined, setJoined] = useState(false),
    [name, setName] = useState(""),
    [list, setList] = useState<MediaDeviceInfo[]>([]),
    [microphone, setMicrophone] = useState(""),
    [camera, setCamera] = useState(""),
    [output, setOutput] = useState(""),
    [muted, setMuted] = useState(false),
    [tiles, setTiles] = useState<Tile[]>([]),
    [, refresh] = useState(0),
    [now, setNow] = useState(Date.now());
  const stop = () => {
    if (closed.current) return finalWork.current;
    closed.current = true;
    finalWork.current = flush.current();
    media.current?.stop();
    devices.current?.stop();
    joinedRef.current = false;
    if (alive.current) {
      setJoined(false);
      refresh((v) => v + 1);
    }
    return finalWork.current;
  };
  const notifyAfter = (pending: Promise<void>) => {
    if (notified.current) return;
    notified.current = true;
    void pending
      .catch(() => {})
      .finally(() => {
        try {
          sessionStorage.removeItem(`trixus-group-request:${id}`);
        } catch {
          /* Preserve the existing fallback when this operation fails. */
        }
        onEnd?.();
      });
  };
  const act = async (fn: () => Promise<void>) => {
    if (busyRef.current || closed.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (alive.current)
        setError(e instanceof Error ? e.message : "Não foi possível concluir a ação.");
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  };
  async function end() {
    const final = stop();
    await Promise.race([final, new Promise((resolve) => setTimeout(resolve, 2000))]);
    void final.catch(() => {});
    await api.end();
    notifyAfter(final);
  }
  if (endRef) endRef.current = end;
  const notifyAfterLatest = useRef(notifyAfter);
  notifyAfterLatest.current = notifyAfter;
  useEffect(() => {
    alive.current = true;
    devices.current = new CallDevices(
      () => {
        if (alive.current) {
          refresh((v) => v + 1);
          media.current?.syncState({
            audio: devices.current?.enabled("audio") ?? false,
            video: devices.current?.enabled("video") ?? false,
          });
        }
      },
      async (kind, track) => {
        if (joinedRef.current) await media.current?.replaceDevice(kind, track);
      },
    );
    let polling = false,
      failures = 0;
    async function poll() {
      if (polling || closed.current) return;
      polling = true;
      try {
        const value = await api.state();
        if (!alive.current) return;
        failures = 0;
        setRoom(value);
        if (value.endedAt || ["LEFT", "REFUSED"].includes(value.admission)) {
          notifyAfterLatest.current(stop());
        }
      } catch (e) {
        if (alive.current && ++failures >= 3) {
          stop();
          setError(e instanceof Error ? e.message : "Chamada indisponível.");
        }
      } finally {
        polling = false;
      }
    }
    void poll();
    let tick = 0;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (++tick % 2 === 0) void poll();
    }, 1000);
    const enumerate = () =>
      void navigator.mediaDevices
        ?.enumerateDevices()
        .then((value) => {
          if (alive.current) setList(value);
        })
        .catch(() => {});
    enumerate();
    navigator.mediaDevices?.addEventListener?.("devicechange", enumerate);
    return () => {
      alive.current = false;
      clearInterval(timer);
      navigator.mediaDevices?.removeEventListener?.("devicechange", enumerate);
      media.current?.stop();
      devices.current?.stop();
    };
  }, [api, id]);
  async function request() {
    await act(async () => {
      if (!requestToken.current) {
        try {
          requestToken.current = sessionStorage.getItem(`trixus-group-request:${id}`) ?? "";
        } catch {
          /* Preserve the existing fallback when this operation fails. */
        }
        if (!requestToken.current) {
          requestToken.current = prepareCallInvitation().requestToken;
          try {
            sessionStorage.setItem(`trixus-group-request:${id}`, requestToken.current);
          } catch {
            /* Preserve the existing fallback when this operation fails. */
          }
        }
      }
      const value = await api.request(requestToken.current, name);
      if (!alive.current || closed.current) return;
      if (value.participantToken) onToken?.(value.participantToken);
      setRoom(value);
    });
  }
  async function enter() {
    await act(async () => {
      const controller = devices.current;
      if (!controller) return;
      await controller.prepare(true, microphone, camera);
      if (!alive.current || closed.current) return;
      const grant = await api.join();
      if (!alive.current || closed.current) return;
      if (!grant.endpoint || !grant.mediaToken)
        throw new Error("A sala não forneceu uma autorização de mídia.");
      const client = new NativeCallSfu(
        (participantId, label, stream, screen) => {
          if (!alive.current || closed.current) return;
          setTiles((previous) => {
            const kept = previous.filter((t) => !(t.id === participantId && t.screen === screen));
            return stream ? [...kept, { id: participantId, name: label, stream, screen }] : kept;
          });
        },
        () => {
          if (alive.current && !closed.current) refresh((v) => v + 1);
        },
        (e) => {
          stop();
          if (alive.current) setError(e instanceof Error ? e.message : "Mídia indisponível.");
        },
      );
      media.current = client;
      await client.connect(grant.endpoint, grant.mediaToken, controller.stream, {
        audio: controller.enabled("audio"),
        video: controller.enabled("video"),
      });
      if (!alive.current || closed.current) {
        client.stop();
        return;
      }
      joinedRef.current = true;
      setJoined(true);
      setRoom(grant);
    });
  }
  async function toggle(kind: "audio" | "video") {
    const controller = devices.current;
    if (!controller) return;
    controller.toggle(kind);
    if (
      joinedRef.current &&
      controller.enabled(kind) &&
      !controller.stream.getTracks().some((t) => t.kind === kind && t.readyState === "live")
    )
      await act(() => controller.select(kind, kind === "audio" ? microphone : camera));
  }
  useEffect(() => {
    if (room)
      onInProgress?.(
        !room.endedAt && (joined || !!room.startedAt || room.participants.some((p) => p.joined)),
      );
  }, [room, joined, onInProgress]);
  const controller = devices.current,
    duration = room?.startedAt
      ? Math.max(0, Math.floor((now - Date.parse(room.startedAt)) / 1000))
      : 0;
  return (
    <section className="flex min-w-0 flex-col gap-3 p-3" aria-label="Sala de chamada TRIXUS">
      <div>
        <h3 className="font-semibold">{room?.instanceName || "Chamada TRIXUS"}</h3>
        <p className="text-xs text-muted-foreground">
          {room?.protocol ? "#" + room.protocol + " · " : ""}Até 8 participantes
          {joined
            ? ` · ${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}`
            : ""}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="order-first grid grid-cols-2 gap-2 lg:grid-cols-3">
        {!guestToken && room && !room.participants.some((p) => p.role === "GUEST" && p.joined) && (
          <MediaTile
            logoUrl={contactAvatarUrl}
            output={output}
            onOutputError={setError}
            tile={{ id: "contact-waiting", name: room.guestName, screen: false }}
            muted={muted}
          />
        )}
        {controller && (
          <MediaTile
            logoUrl={guestToken ? undefined : room?.logoUrl}
            output={output}
            onOutputError={setError}
            tile={{
              id: "local",
              name: guestToken ? name || "Participante" : room?.hostName || "Atendente",
              stream: controller.stream,
              screen: false,
            }}
            muted
            local
          />
        )}
        {room?.participants
          .filter((p) => p.status === "APPROVED" && p.joined && p.id !== room.participantId)
          .map((p) => (
            <MediaTile
              key={p.id}
              logoUrl={p.role === "HOST" ? room.logoUrl : undefined}
              output={output}
              onOutputError={setError}
              tile={
                tiles.find((t) => t.id === p.id && !t.screen) ?? {
                  id: p.id,
                  name: p.name,
                  screen: false,
                }
              }
              muted={muted}
            />
          ))}
        {tiles
          .filter((t) => t.screen)
          .map((tile) => (
            <MediaTile
              key={tile.id + ":screen"}
              output={output}
              onOutputError={setError}
              tile={tile}
              muted={muted}
            />
          ))}
      </div>
      {!closed.current && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Microfone">
              <Select
                value={microphone}
                disabled={busy}
                onChange={(e) => {
                  setMicrophone(e.target.value);
                  void act(() => controller?.select("audio", e.target.value) ?? Promise.resolve());
                }}
              >
                <option value="">Padrão</option>
                {list
                  .filter((d) => d.kind === "audioinput")
                  .map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Microfone ${i + 1}`}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Câmera">
              <Select
                value={camera}
                disabled={busy}
                onChange={(e) => {
                  setCamera(e.target.value);
                  void act(() => controller?.select("video", e.target.value) ?? Promise.resolve());
                }}
              >
                <option value="">Padrão</option>
                {list
                  .filter((d) => d.kind === "videoinput")
                  .map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Câmera ${i + 1}`}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
          <Field label="Saída de áudio">
            <Select
              value={output}
              disabled={
                typeof HTMLMediaElement === "undefined" ||
                !("setSinkId" in HTMLMediaElement.prototype)
              }
              onChange={(e) => setOutput(e.target.value)}
            >
              <option value="">Padrão do dispositivo</option>
              {list
                .filter((d) => d.kind === "audiooutput")
                .map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Saída ${i + 1}`}
                  </option>
                ))}
            </Select>
          </Field>
          <div className="sticky bottom-0 order-last flex min-w-0 flex-nowrap items-center gap-2 overflow-x-auto border-t border-border bg-card py-3 [&>button]:shrink-0">
            {!joined &&
              (guestToken && room?.admission === "INVITED" ? (
                <>
                  <Field label="Seu nome">
                    <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                  </Field>
                  <Button
                    variant="primary"
                    disabled={busy || !name.trim()}
                    onClick={() => void request()}
                  >
                    Solicitar participação
                  </Button>
                </>
              ) : room?.admission === "REQUESTED" ? (
                <p className="text-sm">Aguardando aprovação do responsável.</p>
              ) : (
                <Button
                  variant="primary"
                  disabled={busy || room?.admission !== "APPROVED"}
                  onClick={() => void enter()}
                >
                  Participar agora
                </Button>
              ))}
            <Button
              disabled={busy}
              aria-label={controller?.enabled("audio") ? "Desligar microfone" : "Ligar microfone"}
              onClick={() => void toggle("audio")}
            >
              {controller?.enabled("audio") ? <Mic size={18} /> : <MicOff size={18} />}
            </Button>
            <Button
              disabled={busy}
              aria-label={controller?.enabled("video") ? "Desligar câmera" : "Ligar câmera"}
              onClick={() => void toggle("video")}
            >
              {controller?.enabled("video") ? <Video size={18} /> : <VideoOff size={18} />}
            </Button>
            <Button
              aria-label={muted ? "Ligar áudio recebido" : "Desligar áudio recebido"}
              onClick={() => setMuted(!muted)}
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </Button>
            {joined && (
              <Button
                disabled={busy || !navigator.mediaDevices?.getDisplayMedia}
                aria-label={
                  media.current?.sharingScreen
                    ? "Parar compartilhamento de tela"
                    : "Compartilhar tela"
                }
                onClick={() =>
                  void act(
                    () =>
                      (media.current?.sharingScreen
                        ? media.current.stopScreen()
                        : media.current?.shareScreen()) ?? Promise.resolve(),
                  )
                }
              >
                <MonitorUp size={18} />
              </Button>
            )}
            <Button onClick={() => void end().catch((e) => setError(e.message))}>
              <PhoneOff size={18} />
              {guestToken ? "Sair" : "Encerrar"}
            </Button>
          </div>

          {!guestToken && room?.participants.some((p) => p.status === "REQUESTED") && (
            <div className="space-y-2 rounded-xl border p-3">
              <h4 className="text-sm font-semibold">Solicitações de entrada</h4>
              {room.participants
                .filter((p) => p.status === "REQUESTED")
                .map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-words text-sm">{p.name}</span>
                    <div className="flex gap-2">
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void act(async () => setRoom(await api.decide(p.id, p.revision, false)))
                        }
                      >
                        Recusar
                      </Button>
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void act(async () => setRoom(await api.decide(p.id, p.revision, true)))
                        }
                      >
                        Permitir
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          )}
          <div className="rounded-xl border p-3">
            <h4 className="text-sm font-semibold">
              Participantes ({room?.participants.filter((p) => p.status === "APPROVED").length ?? 0}
              /8)
            </h4>
            {room?.participants
              .filter((p) => p.status === "APPROVED")
              .map((p) => (
                <p key={p.id} className="text-sm">
                  {p.name}
                  {p.role === "HOST" ? " — Responsável" : ""}
                  {p.joined ? "" : " — Aguardando"}
                </p>
              ))}
          </div>
        </>
      )}
      {closed.current && !notified.current && (
        <Button disabled={busy} onClick={() => void end().catch((e) => setError(e.message))}>
          Confirmar {guestToken ? "saída" : "encerramento"}
        </Button>
      )}
      {joined && room && controller && (
        <NativeCallTranscription
          group
          room={{
            ...room,
            status: "IN_PROGRESS",
            hostJoined: true,
            guestJoined: true,
            iceServers: [],
          }}
          stream={controller.stream}
          guestToken={guestToken}
          flushRef={flush}
        />
      )}
      {details}
    </section>
  );
}
