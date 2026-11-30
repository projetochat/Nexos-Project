import { isMediaPermissionDenied } from "./media-permission";
import { screenShareOptions } from "./screen-share-options";
import { CallMutedIndicator } from "./call-muted-indicator";
import { CallDeviceMenu } from "./call-device-menu";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { CallAudioActivity } from "./call-audio-activity";
import { CallParticipantAvatar } from "./call-participant-avatar";
import { NativeCallTranscription } from "./native-call-transcription";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  Settings2,
  Settings,
  LoaderCircle,
  LogIn,
} from "lucide-react";
import {
  Button,
  CallDevices,
  Field,
  Input,
  Select,
  CallRoomLayout,
  CallRoomPanel,
  CallVideoTile,
  CallVideoGrid,
} from "@/components/trixus-library";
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
    <CallVideoTile className={local ? "order-last" : "order-first"} local={local}>
      <CallMutedIndicator
        muted={
          !tile.screen &&
          !tile.stream
            ?.getAudioTracks()
            .some((track) => track.enabled && track.readyState === "live")
        }
      />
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
      <p className="call-tile-name">
        <CallAudioActivity stream={tile.stream} />
        {tile.name}
        {tile.screen ? " — Tela" : ""}
        {local ? " (você)" : ""}
      </p>
    </CallVideoTile>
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
  invitation,
  onInProgress,
  contactAvatarUrl,
}: {
  contactAvatarUrl?: string | null;
  onInProgress?: (active: boolean) => void;
  details?: ReactNode;
  invitation?: ReactNode;
  id: string;
  guestToken?: () => string;
  onToken?: (token: string) => void;
  onEnd?: () => void;
  endRef?: RefObject<() => Promise<void>>;
}) {
  const pendingScreen = useRef<MediaStream | null>(null);
  useEffect(
    () => () => {
      pendingScreen.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );
  async function prepareScreen() {
    try {
      pendingScreen.current?.getTracks().forEach((track) => track.stop());
      pendingScreen.current = await navigator.mediaDevices.getDisplayMedia(screenShareOptions);
    } catch (error) {
      if (!isMediaPermissionDenied(error)) setError("Não foi possível compartilhar a tela.");
    }
  }
  const attendantAvatarUrl = usePresentedSession((state) => state.user?.avatarUrl);
  const flush = useRef<() => Promise<void>>(async () => {}),
    finalWork = useRef<Promise<void>>(Promise.resolve()),
    notified = useRef(false);
  const api = useRef(groupCallTransport(id, guestToken)).current,
    devices = useRef<CallDevices | undefined>(undefined),
    media = useRef<NativeCallSfu | undefined>(undefined),
    alive = useRef(true),
    closed = useRef(false),
    stoppedAt = useRef<number | null>(null),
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
    [muted] = useState(false),
    [tiles, setTiles] = useState<Tile[]>([]),
    [, refresh] = useState(0),
    [showDevices, setShowDevices] = useState(false),
    [showMore, setShowMore] = useState(false),
    [transcribing, setTranscribing] = useState(false),
    [now, setNow] = useState(Date.now());
  const stop = () => {
    if (closed.current) return finalWork.current;
    closed.current = true;
    stoppedAt.current = Date.now();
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
        if (!isMediaPermissionDenied(e))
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
      if (pendingScreen.current) {
        const screen = pendingScreen.current;
        pendingScreen.current = null;
        await client.shareScreen(screen);
      }
    });
  }
  async function toggle(kind: "audio" | "video") {
    const controller = devices.current;
    if (!controller) return;
    await act(() => controller.toggleAvailable(kind, kind === "audio" ? microphone : camera));
  }
  useEffect(() => {
    if (room) onInProgress?.(!room.endedAt && (joined || busy));
  }, [room, joined, busy, onInProgress]);
  const microphoneAvailable =
    list.some((device) => device.kind === "audioinput") || !!devices.current?.active("audio");
  const cameraAvailable =
    list.some((device) => device.kind === "videoinput") || !!devices.current?.active("video");
  const controller = devices.current,
    duration = room?.hostJoinedAt
      ? Math.max(
          0,
          Math.floor(
            ((room.endedAt ? Date.parse(room.endedAt) : (stoppedAt.current ?? now)) -
              Date.parse(room.hostJoinedAt!)) /
              1000,
          ),
        )
      : 0;
  const waiting = guestToken && room?.admission === "REQUESTED";
  const ended = !!room?.endedAt || closed.current;
  return (
    <CallRoomLayout
      logoUrl={room?.logoUrl}
      title={room?.instanceName || "Chamada TRIXUS"}
      subtitle={<>{room?.protocol ? "#" + room.protocol : ""}</>}
      elapsedSeconds={room?.hostJoinedAt ? duration : undefined}
      ended={ended}
      stage={
        <>
          {ended ? (
            <div className="call-waiting" role="status">
              <h2>Chamada encerrada</h2>
              <p>
                {room?.admission === "REFUSED"
                  ? "Sua participação não foi autorizada."
                  : "A comunicação foi finalizada."}
              </p>
            </div>
          ) : (
            <>
              {!joined && guestToken && (
                <div className="call-waiting" role="status">
                  <h2>{waiting ? "Pedindo para participar..." : "Pronto para participar?"}</h2>
                  <p>
                    {waiting
                      ? "Você entrará na chamada assim que o atendente autorizar."
                      : "Configure câmera e microfone antes de participar. Você também pode entrar como ouvinte."}
                  </p>
                </div>
              )}
              <CallVideoGrid
                live={joined}
                count={room?.participants.filter((p) => p.joined).length ?? 0}
              >
                {controller && (
                  <MediaTile
                    logoUrl={guestToken ? undefined : attendantAvatarUrl}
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
                      logoUrl={
                        p.role === "HOST"
                          ? room.logoUrl
                          : p.name === room.guestName
                            ? contactAvatarUrl
                            : undefined
                      }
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
              </CallVideoGrid>
            </>
          )}
        </>
      }
      controls={
        !ended && (
          <>
            {!joined && (
              <>
                {guestToken && room?.admission === "INVITED" ? (
                  <Button
                    variant="primary"
                    disabled={busy || !name.trim()}
                    aria-label="Pedir para participar"
                    title="Pedir para participar"
                    onClick={() => void request()}
                  >
                    <LogIn size={18} />
                    <span className="call-control-label">Pedir para participar</span>
                  </Button>
                ) : waiting ? (
                  <span role="status" className="flex items-center gap-2 text-xs">
                    <LoaderCircle className="size-4 animate-spin" />
                    <span className="call-control-label">Aguardando autorização</span>
                  </span>
                ) : (
                  <Button
                    variant="primary"
                    disabled={busy || room?.admission !== "APPROVED"}
                    aria-label="Entrar na reunião"
                    title="Entrar na reunião"
                    onClick={() => void enter()}
                  >
                    <LogIn size={18} />
                    <span className="call-control-label">Entrar na reunião</span>
                  </Button>
                )}
              </>
            )}
            <CallDeviceMenu
              kind="audio"
              devices={list}
              value={microphone}
              disabled={busy}
              onChange={(value) => {
                setMicrophone(value);
                void act(() => controller?.select("audio", value) ?? Promise.resolve());
              }}
            >
              <Button
                variant="secondary"
                aria-pressed={controller?.active("audio") ?? false}
                data-manually-muted={microphoneAvailable && controller?.enabled("audio") === false}
                title={
                  !microphoneAvailable
                    ? "Microfone indisponível"
                    : controller?.active("audio")
                      ? "Desligar microfone"
                      : "Ligar microfone"
                }
                disabled={busy || !microphoneAvailable}
                aria-label={controller?.active("audio") ? "Desligar microfone" : "Ligar microfone"}
                onClick={() => void toggle("audio")}
              >
                {controller?.active("audio") ? <Mic size={18} /> : <MicOff size={18} />}
              </Button>
            </CallDeviceMenu>
            <CallDeviceMenu
              kind="video"
              devices={list}
              value={camera}
              disabled={busy}
              onChange={(value) => {
                setCamera(value);
                void act(() => controller?.select("video", value) ?? Promise.resolve());
              }}
            >
              <Button
                variant="secondary"
                aria-pressed={controller?.active("video") ?? false}
                data-manually-muted={cameraAvailable && controller?.enabled("video") === false}
                title={
                  !cameraAvailable
                    ? "Câmera indisponível"
                    : controller?.active("video")
                      ? "Desligar câmera"
                      : "Ligar câmera"
                }
                disabled={busy || !cameraAvailable}
                aria-label={controller?.active("video") ? "Desligar câmera" : "Ligar câmera"}
                onClick={() => void toggle("video")}
              >
                {controller?.active("video") ? <Video size={18} /> : <VideoOff size={18} />}
              </Button>
            </CallDeviceMenu>
            {
              <Button
                variant="secondary"
                disabled={busy || !navigator.mediaDevices?.getDisplayMedia}
                aria-label={
                  media.current?.sharingScreen
                    ? "Parar compartilhamento de tela"
                    : "Compartilhar tela"
                }
                title={
                  media.current?.sharingScreen
                    ? "Parar compartilhamento de tela"
                    : "Compartilhar tela"
                }
                onClick={() =>
                  !joined
                    ? void prepareScreen()
                    : void act(
                        () =>
                          (media.current?.sharingScreen
                            ? media.current.stopScreen()
                            : media.current?.shareScreen()) ?? Promise.resolve(),
                      )
                }
              >
                <MonitorUp size={18} />
              </Button>
            }
            {joined && (
              <Button
                variant="secondary"
                className="call-end-button"
                aria-label={guestToken ? "Sair da chamada" : "Encerrar chamada"}
                title={guestToken ? "Sair da chamada" : "Encerrar chamada"}
                onClick={() => void end().catch((e) => setError(e.message))}
              >
                <PhoneOff size={18} />
                <span className="call-control-label">{guestToken ? "Sair" : "Encerrar"}</span>
              </Button>
            )}
            <Button
              variant="secondary"
              aria-label="Mais opções da chamada"
              title="Mais opções da chamada"
              aria-expanded={showMore}
              onClick={() => {
                setShowMore(!showMore);
                setShowDevices(!showMore);
              }}
            >
              <Settings size={18} />
            </Button>
          </>
        )
      }
    >
      {(transcribing || room?.transcriptionRequested) && (
        <p role="status" className="text-xs text-blue-300">
          {transcribing
            ? "● Transcrição ativa"
            : "Transcrição solicitada · consulte as autorizações em Mais opções."}
        </p>
      )}
      {!joined && !ended && invitation}
      {error && !isMediaPermissionDenied(error) && (
        <p
          role="alert"
          className="rounded-xl border border-red-800 bg-red-950 p-3 text-sm text-red-200"
        >
          {error}
        </p>
      )}
      {!ended && guestToken && room?.admission === "INVITED" && (
        <Field label="Seu nome">
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      {!ended && showDevices && (
        <CallRoomPanel title="Dispositivos de áudio e vídeo" open>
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

          <p className="mt-2 text-xs text-muted-foreground">
            {controller?.errors.audio ||
              controller?.errors.video ||
              "A permissão dos dispositivos é controlada pelo navegador. Sem câmera ou microfone, você pode participar como ouvinte."}
          </p>
        </CallRoomPanel>
      )}
      {!guestToken && room?.participants.some((p) => p.status === "REQUESTED") && (
        <div className="call-admission">
          <h4 className="text-sm font-semibold">Alguém está tentando entrar na chamada</h4>
          {room.participants
            .filter((p) => p.status === "REQUESTED")
            .map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words text-sm">{p.name}</span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    className="call-admission-refuse"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => setRoom(await api.decide(p.id, p.revision, false)))
                    }
                  >
                    Recusar
                  </Button>
                  <Button
                    variant="secondary"
                    className="call-admission-accept"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => setRoom(await api.decide(p.id, p.revision, true)))
                    }
                  >
                    Aceitar participação
                  </Button>
                </div>
              </div>
            ))}
        </div>
      )}

      {joined && room && controller && (
        <NativeCallTranscription
          onStatus={setTranscribing}
          expanded={showMore}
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

      <div hidden={!showMore}>{details}</div>
      {closed.current && !notified.current && (
        <Button
          variant="secondary"
          className="call-end-button"
          onClick={() => void end().catch((e) => setError(e.message))}
        >
          Confirmar {guestToken ? "saída" : "encerramento"}
        </Button>
      )}
    </CallRoomLayout>
  );
}
