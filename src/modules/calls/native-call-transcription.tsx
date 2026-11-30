import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/trixus-library";
import {
  nativeCallTransport,
  type NativeCallRoom,
  type CallTranscriptState,
} from "./native-call-api";
import { NativeCallCapture } from "./native-call-capture";
export function NativeCallTranscription({
  room,
  stream,
  guestToken,
  flushRef,
  group = false,
  onStatus,
  expanded = true,
}: {
  group?: boolean;
  onStatus?: (active: boolean) => void;
  expanded?: boolean;
  room: NativeCallRoom;
  stream: MediaStream;
  guestToken?: () => string;
  flushRef: RefObject<() => Promise<void>>;
}) {
  const audioTrackKey = stream
    .getAudioTracks()
    .filter((t) => t.readyState === "live")
    .map((t) => t.id)
    .join(",");
  const api = useRef(nativeCallTransport(room.id, guestToken, group)).current;
  const [state, setState] = useState<CallTranscriptState>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const capture = useRef<NativeCallCapture | undefined>(undefined);
  const next = useRef(1);
  const ending = useRef(false);
  const finalizing = useRef<Promise<void>>(Promise.resolve());
  const revoked = useRef(false);
  useEffect(() => {
    let stopped = false,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await api.transcript();
        if (stopped) return;
        ending.current =
          !!result.endedAt && ["HOST_ENDED", "GUEST_ENDED"].includes(result.endReason ?? "");
        setState({ ...result, active: result.active && !revoked.current });
        next.current = Math.max(next.current, result.nextSequence);
      } catch {
        if (stopped) return;
        setState((s) => (s ? { ...s, active: false } : s));
        setError("Transcrição indisponível. A chamada continua normalmente.");
      }
      timer = setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api]);
  useEffect(() => {
    if (revoked.current || !state?.active || !room.startedAt || !audioTrackKey) return;
    const recorder = new NativeCallCapture(
      stream,
      Date.parse(room.startedAt),
      next.current,
      api.transcriptChunk,
      setError,
    );
    capture.current = recorder;
    recorder.start();
    return () => {
      finalizing.current = recorder.stop(ending.current && !revoked.current);
      if (capture.current === recorder) capture.current = undefined;
    };
  }, [state?.active, state?.revision, room.startedAt, stream, api, audioTrackKey]);
  useEffect(() => {
    flushRef.current = async () => {
      await Promise.all([finalizing.current, capture.current?.stop(true)]);
    };
    return () => {
      void capture.current?.stop(false);
      flushRef.current = async () => {};
    };
  }, [flushRef]);
  async function decide(kind: "request" | "consent", enabled: boolean) {
    if (!enabled) {
      revoked.current = true;
      void capture.current?.stop(false);
      setState((s) => (s ? { ...s, active: false } : s));
    }
    setBusy(true);
    setError("");
    try {
      const result =
        kind === "request"
          ? await api.requestTranscript(enabled)
          : await api.consentTranscript(enabled);
      if (enabled) revoked.current = false;
      next.current = Math.max(next.current, result.nextSequence);
      setState(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível alterar a transcrição.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    onStatus?.(state?.active === true);
    return () => onStatus?.(false);
  }, [onStatus, state?.active]);
  if (!state?.enabled)
    return error ? (
      <p role="status" className="text-xs text-muted-foreground">
        {error}
      </p>
    ) : null;
  return (
    <section className="space-y-2 rounded-xl border p-3" aria-label="Transcrição da chamada">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Transcrição da chamada</h2>
        <span role="status" className="text-xs">
          {state.active
            ? "● Transcrição ativa"
            : state.requested
              ? "Aguardando autorizações"
              : "Desativada"}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        Provedor: {state.provider}. O áudio será processado por esse provedor somente com
        autorização de todos os participantes. O TRIXUS não armazena gravação da chamada. O texto
        pode conter erros.
      </p>
      {!guestToken && (
        <Button disabled={busy} onClick={() => void decide("request", !state.requested)}>
          {state.requested ? "Interromper transcrição" : "Iniciar transcrição"}
        </Button>
      )}
      {state.requested && (
        <Button disabled={busy} onClick={() => void decide("consent", !state.consented)}>
          {state.consented ? "Retirar minha autorização" : "Autorizar transcrição do meu áudio"}
        </Button>
      )}
      {error && (
        <p role="status" className="text-xs text-amber-700">
          {error}
        </p>
      )}
      {!guestToken && expanded && (
        <div className="max-h-48 space-y-2 overflow-y-auto text-sm" aria-live="polite">
          {state.chunks.map((c) => (
            <p key={`${c.speaker}:${c.sequence}`}>
              <span className="text-xs text-muted-foreground">
                {Math.floor(c.start_ms / 60000)
                  .toString()
                  .padStart(2, "0")}
                :
                {Math.floor((c.start_ms / 1000) % 60)
                  .toString()
                  .padStart(2, "0")}{" "}
                — {c.speakerName ?? (c.speaker === "HOST" ? room.hostName : room.guestName)}:{" "}
              </span>
              {c.content
                ? `“${c.content}”`
                : c.status === "EXPIRED"
                  ? "Conteúdo removido pela política de retenção."
                  : (c.error ?? "Processando…")}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
