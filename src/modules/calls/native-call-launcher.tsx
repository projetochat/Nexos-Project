import { CallWindowMaximizeContext } from "@/components/trixus-library/call-window-context";
import { CallInviteActions } from "./call-invite-actions";
import type { CreatedCallInvitation } from "./native-call-context";
import { X, Minus, Fullscreen, Maximize2 } from "lucide-react";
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
  const windowRef = useRef<HTMLElement>(null);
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
  const inviteAttempt = useRef<string | undefined>(undefined);
  const sendingInvite = useRef(false);
  async function invite() {
    if (!room || sendingInvite.current) return;
    sendingInvite.current = true;
    inviteAttempt.current ??= crypto.randomUUID();
    setBusy(true);
    setError("");
    try {
      await nativeCallTransport(room.id).invite(room.inviteToken, inviteAttempt.current);
      inviteAttempt.current = undefined;
      setInvited(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível enviar o convite.");
    } finally {
      sendingInvite.current = false;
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
        // Closing a preview must not end a room another participant has already joined.
        if (
          !state.endedAt &&
          (state.hostJoined || state.guestJoined || group?.participants.some((p) => p.joined))
        ) {
          onClose();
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
        ref={windowRef}
        role="region"
        aria-label="Chamada TRIXUS"
        data-maximized={maximized && !minimized}
        className="native-call-window trixus-call-surface pointer-events-auto absolute bottom-3 right-3 z-[190] flex flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl"
        style={{
          width: "calc(100% - 24px)",
          maxWidth: maximized && !minimized ? "none" : 600,
          maxHeight: maximized && !minimized ? "none" : "calc(100% - 24px)",
          ...(maximized && !minimized ? { top: 12, left: 12 } : {}),
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold leading-5">Chamada TRIXUS</h2>
          <div className="flex items-center gap-2">
            {!minimized && (
              <Button
                variant="secondary"
                aria-label="Tela cheia"
                title="Tela cheia"
                disabled={typeof document === "undefined" || !document.fullscreenEnabled}
                onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen?.();
                  else
                    void windowRef.current
                      ?.querySelector<HTMLElement>(".call-room")
                      ?.requestFullscreen?.()
                      .catch(() => {});
                }}
              >
                <Fullscreen size={16} />
                <span className="text-xs">Tela cheia</span>
              </Button>
            )}
            <Button
              variant="secondary"
              aria-label={minimized ? "Expandir chamada" : "Minimizar chamada"}
              title={minimized ? "Expandir chamada" : "Minimizar chamada"}
              onClick={() => setMinimized((value) => !value)}
            >
              {minimized ? <Maximize2 size={16} /> : <Minus size={16} />}
            </Button>
            {inProgress === false && (
              <Button
                variant="secondary"
                aria-label="Fechar chamada"
                title="Fechar chamada"
                disabled={busy}
                onClick={() => void close()}
              >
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
                ? "flex min-h-0 flex-1 flex-col overflow-hidden text-xs"
                : "min-h-0 overflow-y-auto text-xs"
          }
        >
          {!room ? (
            <p className="p-3">Preparando chamada…</p>
          ) : (
            <CallWindowMaximizeContext.Provider value={() => setMaximized((value) => !value)}>
              <NativeCallRoomView
                invitation={
                  <CallInviteActions
                    url={room.inviteUrl}
                    onInvite={() => void invite()}
                    invited={invited}
                    busy={busy}
                    canInvite={!!room.id}
                    error={error}
                  />
                }
                contactAvatarUrl={contactAvatarUrl}
                id={room.id}
                endRef={endRef}
                onInProgress={setInProgress}
                details={
                  <div className="space-y-3 p-3">
                    <NativeCallHistory dark inline conversationId={conversationId} />
                    {canConfigure && (
                      <section
                        className="rounded-xl border border-border p-3"
                        aria-label="Transcrição de chamadas"
                      >
                        <NativeCallSettings />
                      </section>
                    )}
                  </div>
                }
              />
            </CallWindowMaximizeContext.Provider>
          )}
        </div>
      </section>
    </>
  );
}
