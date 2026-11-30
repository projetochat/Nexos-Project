import { usePresentedSession } from "@/lib/unified-session-runtime";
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
  const [portalHost, setPortalHost] = useState<HTMLDivElement>();
  const [target, setTarget] = useState<{ id: string; node: HTMLElement }>();
  const photos = useRef(new Map<string, string | null>());
  const mount = useCallback((id: string, node: HTMLElement, contactAvatarUrl?: string | null) => {
    photos.current.set(id, contactAvatarUrl ?? null);
    setTarget({ id, node });
    return () =>
      setTarget((current) => (current?.id === id && current.node === node ? undefined : current));
  }, []);
  useEffect(() => {
    const node = document.createElement("div");
    node.className = "pointer-events-none absolute inset-0 z-[190]";
    setPortalHost(node);
    return () => node.remove();
  }, []);
  const [available, setAvailable] = useState(false),
    [active, setActive] = useState<{ conversationId: string; room: CreatedCallInvitation }>();
  const [openVersion, setOpenVersion] = useState(0);
  const sending = useRef(false),
    activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    let alive = true;
    setAvailable(false);
    if (!canCall) return;
    void apiRequest<{ enabled: boolean }>("/chat/calls/capabilities")
      .then(async (c) => {
        if (!alive) return;
        setAvailable(c.enabled);
        if (c.enabled) {
          const restored = await apiRequest<
            (CreatedCallInvitation & { conversationId: string }) | null
          >("/chat/calls/current");
          if (alive && restored && !activeRef.current) {
            const current = { conversationId: restored.conversationId, room: restored };
            activeRef.current = current;
            setActive(current);
          }
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canCall]);
  const activeConversationId = active?.conversationId;
  useLayoutEffect(() => {
    if (!portalHost) return;
    if (activeConversationId && target?.id === activeConversationId)
      target.node.appendChild(portalHost);
    else portalHost.remove();
    return () => portalHost.remove();
  }, [portalHost, target, activeConversationId]);
  async function send(conversationId: string, draft: PreparedCallInvitation) {
    if (!canCall) throw new Error("Sem permissão para fazer chamada de vídeo.");
    if (activeRef.current?.conversationId === conversationId) {
      setOpenVersion((v) => v + 1);
      return;
    }
    if (sending.current) return;
    if (activeRef.current) throw new Error("Encerre a chamada ativa antes de abrir outra.");
    sending.current = true;
    try {
      const existing = await apiRequest<
        (CreatedCallInvitation & { conversationId: string }) | null
      >("/chat/calls/current");
      if (existing) {
        const current = { conversationId: existing.conversationId, room: existing };
        activeRef.current = current;
        setActive(current);
        if (existing.conversationId !== conversationId)
          throw new Error("Encerre a chamada ativa antes de abrir outra.");
        setOpenVersion((v) => v + 1);
        return;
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
      setActive({ conversationId, room });
      activeRef.current = { conversationId, room };
    } finally {
      sending.current = false;
    }
  }
  return (
    <Context.Provider value={{ available: canCall && available, send, mount }}>
      {children}
      {canCall &&
        active &&
        portalHost &&
        createPortal(
          <NativeCallLauncher
            key={active.room.id}
            conversationId={active.conversationId}
            initialRoom={active.room}
            openVersion={openVersion}
            contactAvatarUrl={photos.current.get(active.conversationId)}
            onClose={() => {
              activeRef.current = undefined;
              setActive(undefined);
            }}
            onAvailable={setAvailable}
          />,
          portalHost,
        )}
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
