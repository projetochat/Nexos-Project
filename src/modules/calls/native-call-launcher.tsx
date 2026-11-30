import { CallInviteActions } from "./call-invite-actions";
import type { CreatedCallInvitation } from "./native-call-context";
import { X, Minus, Maximize2, Send } from "lucide-react";
import { NativeCallHistory } from "./native-call-history";
import { NativeCallSettings } from "./native-call-settings";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/trixus-api";
import { Button } from "@/components/trixus-library";
import { NativeCallRoomView } from "./native-call-room";
import { groupCallTransport } from "./group-call-api";
import { nativeCallTransport } from "./native-call-api";
export function NativeCallLauncher({
  conversationId,
  openVersion = 0,
  initialRoom,
  onClose,
  onAvailable,
  contactAvatarUrl,
}: {
  openVersion?: number;
  contactAvatarUrl?: string | null;
  conversationId: string;
  initialRoom: CreatedCallInvitation;
  onClose: () => void;
  onAvailable: (value: boolean) => void;
}) {
  const [minimized, setMinimized] = useState(false),
    [maximized, setMaximized] = useState(false),
    [inProgress, setInProgress] = useState<boolean>();
  useEffect(() => {
    setMinimized(false);
  }, [openVersion]);
  const endRef = useRef<() => Promise<void>>(async () => {});
  const [canConfigure, setCanConfigure] = useState(false);
  const [enabled, setEnabled] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(initialRoom.inviteError ?? "");
  const [room, setRoom] = useState<CreatedCallInvitation | undefined>(initialRoom);
  const [invited, setInvited] = useState(initialRoom.inviteStatus === "QUEUED");
  useEffect(() => {
    let active = true;
    void apiRequest<{ enabled: boolean; canConfigureTranscription: boolean }>(
      "/chat/calls/capabilities",
    )
      .then((c) => {
        if (active) {
          setEnabled(c.enabled);
          onAvailable(c.enabled);
          setCanConfigure(c.canConfigureTranscription);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [onAvailable]);
  async function invite() {
    if (!room) return;
    setBusy(true);
    try {
      await nativeCallTransport(room.id).invite(room.inviteToken);
      setInvited(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível enviar o convite.");
    } finally {
      setBusy(false);
    }
  }
  async function close() {
    if (inProgress !== false) return;
    if (room) {
      try {
        const state = await nativeCallTransport(room.id).state();
        const started =
          state.transport === "SFU"
            ? (() => groupCallTransport(room.id).state())()
            : Promise.resolve(null);
        const group = await started;
        if (
          !state.endedAt &&
          (state.startedAt ||
            state.hostJoined ||
            state.guestJoined ||
            group?.participants.some((p) => p.joined))
        ) {
          setInProgress(true);
          return;
        }
        await endRef.current();
        await nativeCallTransport(room.id).end();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Não foi possível confirmar o encerramento.");
        return;
      }
    }
    onClose();
    setRoom(undefined);
    setInvited(false);
  }
  if (!enabled) return null;
  return (
    <>
      <section
        role="region"
        aria-label="Chamada TRIXUS"
        data-maximized={maximized && !minimized}
        className="native-call-window trixus-call-surface pointer-events-auto absolute bottom-3 right-3 z-[190] flex flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl"
        style={{
          width: "calc(100% - 24px)",
          maxWidth: maximized && !minimized ? "none" : 600,
          maxHeight: maximized && !minimized ? "none" : "min(520px, calc(100% - 24px))",
          ...(maximized && !minimized ? { top: 12, left: 12 } : {}),
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold leading-5">Chamada TRIXUS</h2>
          <div className="flex items-center gap-2">
            {!minimized && (
              <Button
                variant="secondary"
                aria-label={
                  maximized ? "Restaurar tamanho da chamada" : "Maximizar chamada na conversa"
                }
                title={maximized ? "Restaurar tamanho" : "Maximizar na conversa"}
                aria-pressed={maximized}
                onClick={() => setMaximized((value) => !value)}
              >
                <Maximize2 size={16} />
                <span className="text-xs">{maximized ? "Restaurar" : "Maximizar"}</span>
              </Button>
            )}
            <Button
              variant="secondary"
              aria-label={minimized ? "Expandir chamada" : "Minimizar chamada"}
              onClick={() => setMinimized((value) => !value)}
            >
              {minimized ? <Maximize2 size={16} /> : <Minus size={16} />}
            </Button>
            {inProgress === false && (
              <Button aria-label="Fechar chamada" disabled={busy} onClick={() => void close()}>
                <X size={16} />
              </Button>
            )}
          </div>
        </div>
        <div
          className={
            minimized
              ? "hidden"
              : maximized
                ? "min-h-0 flex-1 overflow-hidden text-xs"
                : "min-h-0 overflow-y-auto text-xs"
          }
        >
          {error && (
            <p role="alert" className="p-3 text-sm text-red-600">
              {error}
            </p>
          )}
          {!room ? (
            <p className="p-3">Preparando chamada…</p>
          ) : (
            <NativeCallRoomView
              invitation={
                <>
                  <CallInviteActions url={room.inviteUrl} />
                </>
              }
              contactAvatarUrl={contactAvatarUrl}
              id={room.id}
              endRef={endRef}
              onInProgress={setInProgress}
              details={
                <>
                  <NativeCallHistory dark conversationId={conversationId} />
                  {canConfigure && (
                    <section
                      className="rounded-xl border border-border p-3"
                      aria-label="Transcrição de chamadas"
                    >
                      <NativeCallSettings />
                    </section>
                  )}
                  {!invited && (
                    <div>
                      <p className="mb-2 text-sm text-muted-foreground">
                        Convite preparado para esta conversa.
                      </p>
                      <Button disabled={busy || !room.inviteToken} onClick={() => void invite()}>
                        Enviar convite
                      </Button>
                    </div>
                  )}
                </>
              }
            />
          )}
        </div>
      </section>
    </>
  );
}
