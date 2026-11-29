import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { NativeCallRoomView } from "../../../src/modules/calls/native-call-room";
import "../../../src/styles.css";
/** Same room component as Chat. This public entry has no tenant login or administrative UI. */
export function Guest() {
  const id = /^\/chamada\/([a-f0-9-]{36})$/i.exec(location.pathname)?.[1] ?? "",
    token = useRef(""),
    [ready, setReady] = useState(false);
  useEffect(() => {
    if (!id) return;
    const fragment = new URLSearchParams(location.hash.slice(1)).get("convite"),
      key = `trixus-call:${id}`;
    try {
      token.current = fragment ?? sessionStorage.getItem(key) ?? "";
      if (fragment) sessionStorage.setItem(key, fragment);
    } catch {
      token.current = fragment ?? "";
    } finally {
      if (fragment) history.replaceState(null, "", location.pathname);
      setReady(true);
    }
  }, [id]);
  const read = useCallback(() => token.current, []),
    update = useCallback(
      (value: string) => {
        token.current = value;
        try {
          sessionStorage.setItem(`trixus-call:${id}`, value);
        } catch {
          /* Preserve the existing fallback when this operation fails. */
        }
      },
      [id],
    ),
    end = useCallback(() => {
      token.current = "";
      try {
        sessionStorage.removeItem(`trixus-call:${id}`);
      } catch {
        /* Preserve the existing fallback when this operation fails. */
      }
    }, [id]);
  return (
    <main className="min-h-dvh bg-background p-3 text-foreground">
      <div className="mx-auto max-w-6xl rounded-xl border bg-surface-1">
        {!id ? (
          <p role="alert">Convite inválido.</p>
        ) : (
          ready && <NativeCallRoomView id={id} guestToken={read} onToken={update} onEnd={end} />
        )}
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Guest />);
