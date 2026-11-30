import {
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
  onUnifiedSessionContextBoundary,
} from "@/lib/unified-session-runtime";
import { createPortal } from "react-dom";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiRequest } from "@/lib/trixus-api";
import {
  NativeCallContext as Context,
  type PreparedCallInvitation,
  type CreatedCallInvitation,
} from "./native-call-context";
import { NativeCallLauncher } from "./native-call-launcher";
/** The Chat route owns the room; opening it does not send the invitation. */
export function NativeCallHostProvider({ children }: { children: ReactNode }) {
  const canCall = usePresentedSession(
    (state) => state.user?.permissions?.includes("chat.calls.create") ?? false,
  );
  const identity = usePresentedSession(
    (state) => `${state.user?.empresaId ?? ""}:${state.user?.id ?? ""}`,
  );
  const [boundary, setBoundary] = useState(0);
  const cacheKey = `trixus-call-room:${identity}`;
  const recover = useCallback(
    (room: CreatedCallInvitation & { conversationId: string }) => {
      try {
        const saved = JSON.parse(
          sessionStorage.getItem(`${cacheKey}:${room.conversationId}`) ??
            sessionStorage.getItem(cacheKey) ??
            "null",
        );
        if (
          saved?.conversationId === room.conversationId &&
          (!saved.id || saved.id === room.id) &&
          /^[A-Za-z0-9_-]{43}$/.test(saved.inviteToken)
        )
          return {
            ...room,
            inviteToken: saved.inviteToken,
            inviteUrl:
              room.inviteUrl ||
              saved.inviteUrl ||
              new URL("/c", window.location.origin).href + "#" + saved.inviteToken,
            inviteError: null,
          };
      } catch {
        /* Storage may be unavailable; never bypass server authority. */
      }
      return room;
    },
    [cacheKey],
  );
  const [target, setTarget] = useState<{ id: string; node: HTMLElement }>();
  const photos = useRef(new Map<string, string | null>());
  const mount = useCallback((id: string, node: HTMLElement, contactAvatarUrl?: string | null) => {
    photos.current.set(id, contactAvatarUrl ?? null);
    setTarget({ id, node });
    return () =>
      setTarget((current) => (current?.id === id && current.node === node ? undefined : current));
  }, []);
  const [available, setAvailable] = useState(false),
    [active, setActive] = useState<
      Record<string, { conversationId: string; room: CreatedCallInvitation; openVersion: number }>
    >({});
  const sending = useRef(false),
    activeRef = useRef(active);
  activeRef.current = active;
  useEffect(
    () =>
      onUnifiedSessionContextBoundary(() => {
        activeRef.current = {};
        setActive({});
        setBoundary((v) => v + 1);
      }),
    [],
  );
  useEffect(() => {
    let alive = true;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    activeRef.current = {};
    setActive({});
    setAvailable(false);
    if (!canCall) return;
    void apiRequest<{ enabled: boolean }>("/chat/calls/capabilities")
      .then(async (c) => {
        assertCurrent();
        if (!alive) return;
        setAvailable(c.enabled);
        if (c.enabled) {
          const restored = await apiRequest<
            (CreatedCallInvitation & { conversationId: string }) | null
          >("/chat/calls/current");
          assertCurrent();
          if (alive && restored && !activeRef.current[restored.conversationId]) {
            const current = {
              conversationId: restored.conversationId,
              room: recover(restored),
              openVersion: 0,
            };
            activeRef.current = { ...activeRef.current, [current.conversationId]: current };
            setActive(activeRef.current);
          }
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canCall, identity, boundary, recover]);
  useEffect(() => {
    if (!canCall || !available || !target || activeRef.current[target.id]) return;
    let alive = true;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    const conversationId = target.id;
    void apiRequest<(CreatedCallInvitation & { conversationId: string }) | null>(
      `/chat/calls/current?conversationId=${encodeURIComponent(conversationId)}`,
    )
      .then((restored) => {
        assertCurrent();
        if (
          !alive ||
          !restored ||
          restored.conversationId !== conversationId ||
          activeRef.current[conversationId]
        )
          return;
        activeRef.current = {
          ...activeRef.current,
          [conversationId]: { conversationId, room: recover(restored), openVersion: 0 },
        };
        setActive(activeRef.current);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canCall, available, target, recover]);
  async function send(conversationId: string, draft: PreparedCallInvitation) {
    if (!canCall) throw new Error("Sem permissão para fazer chamada de vídeo.");
    if (sending.current) return;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    sending.current = true;
    try {
      const existing = await apiRequest<
        (CreatedCallInvitation & { conversationId: string }) | null
      >(`/chat/calls/current?conversationId=${encodeURIComponent(conversationId)}`);
      assertCurrent();
      if (existing) {
        const current = {
          conversationId,
          room: recover(existing),
          openVersion: (activeRef.current[conversationId]?.openVersion ?? 0) + 1,
        };
        activeRef.current = { ...activeRef.current, [conversationId]: current };
        setActive(activeRef.current);
        return;
      }
      try {
        sessionStorage.setItem(
          `${cacheKey}:${conversationId}`,
          JSON.stringify({ conversationId, inviteToken: draft.requestToken }),
        );
      } catch {
        /* Memory-only fallback remains available. */
      }
      const room = await apiRequest<CreatedCallInvitation>("/chat/calls", {
        method: "POST",
        body: JSON.stringify({
          conversationId,
          mode: "VIDEO",
          sendInvite: false,
          requestToken: draft.requestToken,
        }),
      });
      assertCurrent();
      try {
        sessionStorage.setItem(
          `${cacheKey}:${conversationId}`,
          JSON.stringify({ ...room, conversationId }),
        );
      } catch {
        /* Memory-only fallback remains available. */
      }
      activeRef.current = {
        ...activeRef.current,
        [conversationId]: { conversationId, room, openVersion: 0 },
      };
      setActive(activeRef.current);
    } finally {
      sending.current = false;
    }
  }
  return (
    <Context.Provider value={{ available: canCall && available, send, mount }}>
      {children}
      {canCall &&
        Object.values(active).map((current) => (
          <ConversationCallPortal
            key={current.room.id}
            target={target?.id === current.conversationId ? target.node : undefined}
          >
            <NativeCallLauncher
              conversationId={current.conversationId}
              initialRoom={current.room}
              openVersion={current.openVersion}
              contactAvatarUrl={photos.current.get(current.conversationId)}
              onClose={() => {
                try {
                  sessionStorage.removeItem(`${cacheKey}:${current.conversationId}`);
                } catch {
                  /* Storage unavailable. */
                }
                const next = { ...activeRef.current };
                delete next[current.conversationId];
                activeRef.current = next;
                setActive(next);
              }}
              onAvailable={setAvailable}
            />
          </ConversationCallPortal>
        ))}
    </Context.Provider>
  );
}
/** The visible call belongs to its originating conversation; moving routes does not recreate its media session. */
export function NativeCallConversationHost({
  conversationId,
  contactAvatarUrl,
}: {
  conversationId: string;
  contactAvatarUrl?: string | null;
}) {
  const node = useRef<HTMLDivElement>(null),
    { mount } = useContext(Context);
  useLayoutEffect(() => {
    if (node.current) return mount(conversationId, node.current, contactAvatarUrl);
  }, [conversationId, mount, contactAvatarUrl]);
  return (
    <div
      ref={node}
      className="pointer-events-none absolute inset-0 z-[190]"
      data-native-call-conversation={conversationId}
    />
  );
}

/** Detach hidden rooms without unmounting their media or signaling. */
function ConversationCallPortal({
  target,
  children,
}: {
  target?: HTMLElement;
  children: ReactNode;
}) {
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.className = "pointer-events-none absolute inset-0 z-[190]";
    return node;
  });
  useLayoutEffect(() => {
    if (target) target.appendChild(host);
    else host.remove();
    return () => host.remove();
  }, [host, target]);
  return createPortal(children, host);
}
