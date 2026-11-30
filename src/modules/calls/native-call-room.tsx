import { isMediaPermissionDenied } from "./media-permission";
import { screenShareOptions } from "./screen-share-options";
import { CallMutedIndicator } from "./call-muted-indicator";
import { CallDeviceMenu } from "./call-device-menu";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { CallAudioActivity } from "./call-audio-activity";
import { CallParticipantAvatar } from "./call-participant-avatar";
import { GroupCallRoomView } from "./group-call-room";
import { Switch } from "@/components/ui/switch";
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
  Field,
  Select,
  LogoMark,
  CallDevices,
  CallRoomLayout,
  CallRoomPanel,
  CallVideoTile,
  CallVideoGrid,
} from "@/components/trixus-library";
import { NativeCallPeer } from "./native-call-peer";
import { nativeCallTransport, type NativeCallRoom } from "./native-call-api";
import { NativeCallTranscription } from "./native-call-transcription";
/** Public preview, scoped admission and two-party media share this room. Device absence permits listening. */
type CallRoomProps = {
  contactAvatarUrl?: string | null;
  onInProgress?: (active: boolean) => void;
  details?: ReactNode;
  invitation?: ReactNode;
  id: string;
  guestToken?: () => string;
  onToken?: (token: string) => void;
  onEnd?: () => void;
  endRef?: RefObject<() => Promise<void>>;
};
export function NativeCallRoomView(props: CallRoomProps) {
  const [transport, setTransport] = useState<"P2P" | "SFU">(),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setError("");
    void nativeCallTransport(props.id, props.guestToken)
      .state()
      .then((room) => {
        if (alive) setTransport(room.transport ?? "P2P");
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [props.id, props.guestToken, attempt]);
  if (error)
    return (
      <div className="trixus-call-surface call-waiting space-y-3 p-3">
        <h2>Chamada indisponível</h2>
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
        <Button onClick={() => setAttempt((value) => value + 1)}>Tentar novamente</Button>
      </div>
    );
  if (!transport)
    return (
      <p className="trixus-call-surface p-3 text-sm" role="status">
        Preparando sala…
      </p>
    );
  return transport === "SFU" ? (
    <GroupCallRoomView {...props} />
  ) : (
    <BilateralCallRoomView {...props} />
  );
}
function BilateralCallRoomView({
  id,
  guestToken,
  onToken,
  onEnd,
  endRef,
  details,
  invitation,
  onInProgress,
  contactAvatarUrl,
}: CallRoomProps) {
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
  const [room, setRoom] = useState<NativeCallRoom>(),
    [error, setError] = useState(""),
    [joined, setJoined] = useState(false),
    [localClosed, setLocalClosed] = useState(false),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("Preparando sala");
  const [deviceList, setDeviceList] = useState<MediaDeviceInfo[]>([]),
    [microphone, setMicrophone] = useState(""),
    [camera, setCamera] = useState(""),
    [output, setOutput] = useState(""),
    [listenOnly, setListenOnly] = useState(false),
    [receivedMuted] = useState(false),
    [remoteCamera, setRemoteCamera] = useState(false),
    [remoteAudio, setRemoteAudio] = useState<boolean | null>(null),
    [showDevices, setShowDevices] = useState(false),
    [showMore, setShowMore] = useState(false),
    [transcribing, setTranscribing] = useState(false),
    [now, setNow] = useState(Date.now());
  const [, refreshDevices] = useState(0);
  const devices = useRef<CallDevices | undefined>(undefined),
    peer = useRef<NativeCallPeer | undefined>(undefined),
    joinedRef = useRef(false),
    alive = useRef(true),
    working = useRef(false),
    waitingToken = useRef(""),
    entering = useRef(false);
  const localVideo = useRef<HTMLVideoElement>(null),
    remoteVideo = useRef<HTMLVideoElement>(null),
    remoteStream = useRef<MediaStream | null>(null),
    flush = useRef<() => Promise<void>>(async () => {}),
    finalizing = useRef(false),
    finalWork = useRef<Promise<void>>(Promise.resolve()),
    notified = useRef(false),
    stoppedAt = useRef<number | null>(null);
  const api = useRef(nativeCallTransport(id, guestToken)).current;
  async function listDevices() {
    try {
      setDeviceList(await navigator.mediaDevices.enumerateDevices());
    } catch {
      setDeviceList([]);
    }
  }
  function cut() {
    if (!finalizing.current) {
      finalizing.current = true;
      stoppedAt.current = Date.now();
      setLocalClosed(true);
      finalWork.current = flush.current();
      peer.current?.stop();
      devices.current?.stop();
      joinedRef.current = false;
      setJoined(false);
    }
    return finalWork.current;
  }
  async function finish() {
    const final = cut();
    await Promise.race([final, new Promise((resolve) => setTimeout(resolve, 2000))]);
    if (!notified.current) {
      notified.current = true;
      void final
        .catch(() => {})
        .finally(() => {
          try {
            sessionStorage.removeItem(`trixus-call-request:${id}`);
          } catch {
            /* Preserve the existing fallback when this operation fails. */
          }
          onEnd?.();
        });
    }
  }
  useEffect(() => {
    alive.current = true;
    devices.current = new CallDevices(
      () => {
        if (alive.current) {
          refreshDevices((v) => v + 1);
          peer.current?.publishState();
          if (localVideo.current) localVideo.current.srcObject = devices.current?.stream ?? null;
        }
      },
      async (kind, track) => {
        await peer.current?.replaceDevice(kind, track);
      },
    );
    void listDevices();
    const changed = () => void listDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", changed);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive.current = false;
      clearInterval(clock);
      navigator.mediaDevices?.removeEventListener?.("devicechange", changed);
      peer.current?.stop();
      devices.current?.stop();
    };
  }, []);
  const guestTokenLatest = useRef(guestToken);
  guestTokenLatest.current = guestToken;
  const finishLatest = useRef(finish);
  finishLatest.current = finish;
  useEffect(() => {
    let stopped = false,
      cursor = "0",
      failures = 0,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const capability = guestTokenLatest.current?.();
      try {
        const result = joinedRef.current
          ? await api.poll(cursor)
          : { room: await api.state(), signals: [] };
        if (stopped) return;
        failures = 0;
        setRoom(result.room);
        if (result.room.endedAt) {
          setStatus(
            result.room.admission === "REFUSED"
              ? "Participação recusada pelo atendente"
              : "Chamada encerrada",
          );
          await finishLatest.current();
          return;
        }
        if (joinedRef.current) {
          for (const event of result.signals) {
            await peer.current?.receive(event.signal);
            cursor = event.id;
          }
          if (!guestTokenLatest.current && result.room.guestJoined) await peer.current?.offer();
        } else if (guestTokenLatest.current && result.room.admission === "REQUESTED")
          setStatus("Aguardando autorização do atendente");
        else if (guestTokenLatest.current && result.room.admission === "APPROVED")
          setStatus("Participação autorizada. Entre quando estiver pronto.");
        else if (!finalizing.current) setStatus("Configure seus dispositivos antes de participar");
      } catch (e) {
        if (stopped) return;
        if (capability === guestTokenLatest.current?.()) {
          setError(e instanceof Error ? e.message : "Sala indisponível.");
          if (++failures >= 3 && joinedRef.current) {
            setStatus("Conexão interrompida");
            await finishLatest.current();
            return;
          }
        }
      }
      if (!stopped) timer = setTimeout(() => void poll(), 1000);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api]);
  async function prepare() {
    if (!room || working.current || finalizing.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await devices.current?.prepare(room.mode === "VIDEO", microphone, camera);
      await listDevices();
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function enter() {
    if (!room || working.current || entering.current || finalizing.current) return;
    entering.current = true;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const controller = devices.current;
      if (!controller) throw new Error("Aguarde a preparação dos dispositivos.");
      if (!listenOnly) await controller.prepare(room.mode === "VIDEO", microphone, camera);
      if (!alive.current || finalizing.current) return;
      const admitted = await api.join();
      if (!alive.current || finalizing.current) return;
      if (admitted.participantToken) onToken?.(admitted.participantToken);
      setRoom(admitted);
      peer.current = new NativeCallPeer(
        guestToken ? "GUEST" : "HOST",
        controller.stream,
        admitted.iceServers,
        async (signal) => {
          await api.signal(signal);
        },
        (incoming) => {
          remoteStream.current = incoming;
          if (remoteVideo.current) remoteVideo.current.srcObject = incoming;
        },
        (state) => {
          if (!alive.current || finalizing.current) return;
          setStatus(
            state === "connected"
              ? "Em chamada"
              : state === "failed"
                ? "Reconectando"
                : "Conectando",
          );
          if (state === "connected")
            void api
              .join(true)
              .then((value) => {
                if (alive.current && !finalizing.current) setRoom(value);
              })
              .catch((e) => setError(e.message));
        },
        (e) => setError(e instanceof Error ? e.message : "Falha de mídia."),
        admitted.mode,
        (value) => {
          setRemoteCamera(value.video);
          setRemoteAudio(value.audio);
        },
      );
      if (localVideo.current) localVideo.current.srcObject = controller.stream;
      joinedRef.current = true;
      setJoined(true);
      setStatus("Aguardando o outro participante");
      if (pendingScreen.current) {
        const screen = pendingScreen.current;
        pendingScreen.current = null;
        await peer.current.shareScreen(screen);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível entrar.");
    } finally {
      entering.current = false;
      working.current = false;
      setBusy(false);
    }
  }
  async function requestAdmission() {
    if (!room || working.current || finalizing.current) return;
    if (!listenOnly) await prepare();
    if (!alive.current || finalizing.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      if (!waitingToken.current) {
        try {
          waitingToken.current = sessionStorage.getItem(`trixus-call-request:${id}`) ?? "";
        } catch {
          /* Preserve the existing fallback when this operation fails. */
        }
        if (!waitingToken.current) {
          const bytes = crypto.getRandomValues(new Uint8Array(32));
          waitingToken.current = btoa(String.fromCharCode(...bytes))
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "");
          try {
            sessionStorage.setItem(`trixus-call-request:${id}`, waitingToken.current);
          } catch {
            /* Preserve the existing fallback when this operation fails. */
          }
        }
      }
      const result = await api.requestAdmission(waitingToken.current);
      if (result.participantToken) onToken?.(result.participantToken);
      setRoom(result);
      setStatus("Aguardando autorização do atendente");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível solicitar participação.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function decide(accepted: boolean) {
    if (!room || busy) return;
    setBusy(true);
    try {
      setRoom(await api.decideAdmission(accepted, room.admissionRevision ?? 0));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível responder à solicitação.");
    } finally {
      setBusy(false);
    }
  }
  async function end() {
    setBusy(true);
    setStatus("Encerrando chamada");
    const final = cut();
    try {
      await Promise.race([final, new Promise((resolve) => setTimeout(resolve, 2000))]);
      setRoom(await api.end());
      await finish();
      setStatus("Chamada encerrada");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível confirmar o encerramento.");
      throw e;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (endRef) endRef.current = end;
    return () => {
      if (endRef) endRef.current = async () => {};
    };
  });
  async function selectDevice(kind: "audio" | "video", value: string) {
    if (kind === "audio") setMicrophone(value);
    else setCamera(value);
    await devices.current?.select(kind, value);
    await listDevices();
  }
  async function selectOutput(value: string) {
    setOutput(value);
    try {
      const media = remoteVideo.current as
        | (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> })
        | null;
      if (!media?.setSinkId) throw new Error("Seleção de saída indisponível neste navegador.");
      await media.setSinkId(value);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível selecionar a saída.");
    }
  }
  const inProgress = room ? !room.endedAt && (joined || busy) : undefined;
  useEffect(() => {
    if (inProgress !== undefined) onInProgress?.(inProgress);
  }, [inProgress, onInProgress]);
  const microphoneAvailable =
    deviceList.some((device) => device.kind === "audioinput") || !!devices.current?.active("audio");
  const cameraAvailable =
    deviceList.some((device) => device.kind === "videoinput") || !!devices.current?.active("video");
  const controller = devices.current,
    hasAudio = !!controller?.stream.getAudioTracks().some((t) => t.readyState !== "ended"),
    hasVideo = !!controller?.stream.getVideoTracks().some((t) => t.readyState !== "ended");
  const duration = room?.hostJoinedAt
    ? Math.max(
        0,
        Math.floor(
          ((room.endedAt ? Date.parse(room.endedAt) : (stoppedAt.current ?? now)) -
            Date.parse(room.hostJoinedAt!)) /
            1000,
        ),
      )
    : 0;
  const statusText = (kind: "audio" | "video") =>
    controller?.errors[kind] ??
    {
      unprepared: "Não preparado",
      ready: "Disponível e ligado",
      off: "Desligado",
      denied: "Permissão negada; você pode participar como ouvinte",
      unavailable: "Dispositivo indisponível; você pode participar como ouvinte",
    }[controller?.state[kind] ?? "unprepared"];
  const ended = !!room?.endedAt || localClosed;
  const waiting = guestToken && room?.admission === "REQUESTED";
  return (
    <CallRoomLayout
      logoUrl={room?.logoUrl}
      title={room?.instanceName ?? "Chamada TRIXUS"}
      subtitle={<>{room?.protocol ? `#${room.protocol}` : ""}</>}
      elapsedSeconds={room?.hostJoinedAt ? duration : undefined}
      ended={ended}
      stage={
        <>
          {ended ? (
            <div className="call-waiting" role="status">
              <h2>Chamada encerrada</h2>
              <p>A comunicação foi finalizada.</p>
            </div>
          ) : (
            <>
              {!joined && guestToken && (
                <div className="call-waiting" role="status">
                  <h2>{waiting ? "Pedindo para participar..." : "Pronto para participar?"}</h2>
                  <p>
                    {waiting
                      ? "Você entrará na chamada assim que o atendente autorizar."
                      : "Configure seus dispositivos antes de participar."}
                  </p>
                </div>
              )}
              {room && (
                <CallVideoGrid
                  live={joined}
                  count={1 + Number(guestToken ? room.hostJoined : room.guestJoined)}
                >
                  {(guestToken ? room.hostJoined : room.guestJoined) && (
                    <CallVideoTile>
                      <CallMutedIndicator muted={remoteAudio === false} />
                      <video
                        ref={(node) => {
                          remoteVideo.current = node;
                          if (node) node.srcObject = remoteStream.current;
                        }}
                        autoPlay
                        playsInline
                        muted={receivedMuted}
                        className="aspect-video w-full"
                        aria-label="Outro participante"
                      />
                      {!remoteCamera && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                          <CallParticipantAvatar
                            name={guestToken ? room.hostName : room.guestName}
                            src={guestToken ? room.logoUrl : contactAvatarUrl}
                          />
                        </div>
                      )}
                      <span className="call-tile-name">
                        <CallAudioActivity
                          stream={remoteVideo.current?.srcObject as MediaStream | null}
                        />
                        {guestToken ? room.hostName : room.guestName}
                      </span>
                    </CallVideoTile>
                  )}
                  <CallVideoTile local>
                    <CallMutedIndicator muted={!controller?.active("audio")} />
                    <video
                      ref={localVideo}
                      autoPlay
                      playsInline
                      muted
                      className="aspect-video w-full"
                      aria-label="Sua câmera"
                    />
                    {(!hasVideo || controller?.state.video !== "ready") && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                        <CallParticipantAvatar
                          name={guestToken ? room.guestName : room.hostName}
                          src={guestToken ? undefined : attendantAvatarUrl}
                        />
                      </div>
                    )}
                    <span className="call-tile-name">
                      <CallAudioActivity stream={controller?.stream} />
                      {guestToken ? room.guestName : room.hostName} (você)
                    </span>
                  </CallVideoTile>
                </CallVideoGrid>
              )}
            </>
          )}
        </>
      }
      controls={
        !ended && (
          <>
            {!joined && (
              <>
                {guestToken && room?.admission !== "APPROVED" ? (
                  <Button
                    variant="primary"
                    disabled={!room || busy || room.admission === "REQUESTED"}
                    aria-label={
                      room?.admission === "REQUESTED"
                        ? "Aguardando autorização"
                        : "Solicitar participação"
                    }
                    title="Solicitar participação"
                    onClick={() => void requestAdmission()}
                  >
                    <LogIn size={18} />
                    <span className="call-control-label">
                      {room?.admission === "REQUESTED"
                        ? "Aguardando autorização"
                        : "Solicitar participação"}
                    </span>
                  </Button>
                ) : (
                  <Button
                    disabled={!room || busy}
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
              devices={deviceList}
              value={microphone}
              disabled={busy}
              onChange={(value) => void selectDevice("audio", value)}
            >
              <Button
                variant="secondary"
                disabled={busy || !microphoneAvailable}
                title={
                  !microphoneAvailable
                    ? "Microfone indisponível"
                    : controller?.active("audio")
                      ? "Desligar microfone"
                      : "Ligar microfone"
                }
                aria-label={controller?.active("audio") ? "Desligar microfone" : "Ligar microfone"}
                aria-pressed={controller?.active("audio")}
                data-manually-muted={microphoneAvailable && controller?.enabled("audio") === false}
                onClick={() => void controller?.toggleAvailable("audio", microphone)}
              >
                {controller?.active("audio") ? <Mic size={18} /> : <MicOff size={18} />}
              </Button>
            </CallDeviceMenu>
            {room?.mode === "VIDEO" && (
              <CallDeviceMenu
                kind="video"
                devices={deviceList}
                value={camera}
                disabled={busy}
                onChange={(value) => void selectDevice("video", value)}
              >
                <Button
                  variant="secondary"
                  disabled={busy || !cameraAvailable}
                  title={
                    !cameraAvailable
                      ? "Câmera indisponível"
                      : controller?.active("video")
                        ? "Desligar câmera"
                        : "Ligar câmera"
                  }
                  aria-label={controller?.active("video") ? "Desligar câmera" : "Ligar câmera"}
                  aria-pressed={controller?.active("video")}
                  data-manually-muted={cameraAvailable && controller?.enabled("video") === false}
                  onClick={() => void controller?.toggleAvailable("video", camera)}
                >
                  {controller?.active("video") ? <Video size={18} /> : <VideoOff size={18} />}
                </Button>
              </CallDeviceMenu>
            )}
            {
              <Button
                variant="secondary"
                disabled={!navigator.mediaDevices?.getDisplayMedia}
                aria-label="Compartilhar tela"
                title="Compartilhar tela"
                onClick={() =>
                  void (joined
                    ? peer.current?.shareScreen().catch((e) => {
                        if (!isMediaPermissionDenied(e)) setError(e.message);
                      })
                    : prepareScreen())
                }
              >
                <MonitorUp size={18} />
              </Button>
            }
            {joined && (
              <Button
                variant="secondary"
                className="call-end-button"
                aria-label="Encerrar chamada"
                title="Encerrar chamada"
                disabled={busy || !room}
                onClick={() => void end().catch(() => {})}
              >
                <PhoneOff size={18} />
                <span className="call-control-label">Encerrar</span>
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
      {transcribing && (
        <p role="status" className="text-xs text-blue-300">
          ● Transcrição ativa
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
      {!ended && showDevices && (
        <CallRoomPanel title="Dispositivos de áudio e vídeo" open>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Field label="Microfone" hint={statusText("audio")}>
              <Select
                disabled={busy}
                value={microphone}
                onChange={(e) => void selectDevice("audio", e.target.value)}
              >
                <option value="">Padrão do dispositivo</option>
                {deviceList
                  .filter((d) => d.kind === "audioinput")
                  .map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Microfone ${i + 1}`}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Saída de áudio">
              <Select
                disabled={
                  !remoteVideo.current ||
                  typeof (remoteVideo.current as HTMLVideoElement & { setSinkId?: unknown })
                    .setSinkId !== "function"
                }
                value={output}
                onChange={(e) => void selectOutput(e.target.value)}
              >
                <option value="">Padrão do dispositivo</option>
                {deviceList
                  .filter((d) => d.kind === "audiooutput")
                  .map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Saída ${i + 1}`}
                    </option>
                  ))}
              </Select>
            </Field>
            {room?.mode === "VIDEO" && (
              <Field label="Câmera" hint={statusText("video")}>
                <Select
                  disabled={busy}
                  value={camera}
                  onChange={(e) => void selectDevice("video", e.target.value)}
                >
                  <option value="">Padrão do dispositivo</option>
                  {deviceList
                    .filter((d) => d.kind === "videoinput")
                    .map((d, i) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Câmera ${i + 1}`}
                      </option>
                    ))}
                </Select>
              </Field>
            )}
          </div>

          {!joined && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <Switch
                checked={listenOnly}
                onCheckedChange={(checked) => {
                  setListenOnly(checked);
                  if (checked) {
                    controller?.setEnabled("audio", false);
                    controller?.setEnabled("video", false);
                  }
                }}
              />
              Participar como ouvinte
            </label>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            O TRIXUS não grava esta chamada. Câmera e microfone dependem da autorização do
            navegador.
          </p>
        </CallRoomPanel>
      )}
      {!guestToken && room?.admission === "REQUESTED" && (
        <div role="status" className="call-admission text-sm">
          <p>
            Alguém está tentando entrar na chamada: <strong>{room.guestName}</strong>.
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              className="call-admission-accept"
              disabled={busy}
              onClick={() => void decide(true)}
            >
              Aceitar participação
            </Button>
            <Button
              className="call-admission-refuse"
              disabled={busy}
              onClick={() => void decide(false)}
            >
              Recusar participação
            </Button>
          </div>
        </div>
      )}

      {joined && room && controller && (
        <NativeCallTranscription
          onStatus={setTranscribing}
          expanded={showMore}
          room={room}
          stream={controller.stream}
          guestToken={guestToken}
          flushRef={flush}
        />
      )}

      <div hidden={!showMore}>{details}</div>
      {localClosed && !room?.endedAt && (
        <Button
          variant="secondary"
          className="call-end-button"
          disabled={busy}
          onClick={() => void end().catch(() => {})}
        >
          Confirmar encerramento
        </Button>
      )}
    </CallRoomLayout>
  );
}
