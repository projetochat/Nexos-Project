import { useCallback, useRef, useState, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { NativeCallRoomView } from "@/modules/calls/native-call-room";
export const Route = createFileRoute("/chamada/$callId")({ component: PublicCall });
function PublicCall() {
  const { callId } = Route.useParams();
  const token = useRef("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const key = `trixus-call:${callId}`;
    const fragment = new URLSearchParams(window.location.hash.slice(1)).get("convite");
    token.current = fragment ?? "";
    try {
      if (fragment) sessionStorage.setItem(key, fragment);
      else token.current = sessionStorage.getItem(key) ?? "";
    } catch {
      /* In-memory admission remains available when storage is disabled. */
    } finally {
      if (fragment) window.history.replaceState(null, "", window.location.pathname);
    }
    setReady(true);
  }, [callId]);
  const readToken = useCallback(() => token.current, []);
  const updateToken = useCallback(
    (value: string) => {
      token.current = value;
      try {
        sessionStorage.setItem(`trixus-call:${callId}`, value);
      } catch {
        /* Preserve the existing fallback when this operation fails. */
      }
    },
    [callId],
  );
  const end = useCallback(() => {
    token.current = "";
    try {
      sessionStorage.removeItem(`trixus-call:${callId}`);
    } catch {
      /* Preserve the existing fallback when this operation fails. */
    }
  }, [callId]);
  return (
    <main className="min-h-dvh bg-background p-3 text-foreground">
      <div className="mx-auto max-w-4xl rounded-xl border bg-surface-1">
        {ready && (
          <NativeCallRoomView
            key={callId}
            id={callId}
            guestToken={readToken}
            onToken={updateToken}
            onEnd={end}
          />
        )}
      </div>
    </main>
  );
}
