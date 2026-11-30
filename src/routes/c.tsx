import { useEffect, useState, useRef } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { trixusApiBaseUrl } from "@/lib/trixus-api";
export const Route = createFileRoute("/c")({
  head: () => ({
    meta: [
      { name: "referrer", content: "no-referrer" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ShortCallInvitation,
});
export function ShortCallInvitation({ initialToken }: { initialToken?: string } = {}) {
  const [error, setError] = useState("");
  const invitation = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    const fragment = window.location.hash.slice(1);
    let token = invitation.current ?? initialToken ?? fragment;
    try {
      if (fragment) sessionStorage.setItem("trixus-call-short-pending", fragment);
      else if (!token) token = sessionStorage.getItem("trixus-call-short-pending") ?? "";
    } catch {
      // Keep the in-memory token when browser storage is unavailable.
    }
    invitation.current = token;
    window.history.replaceState(null, "", window.location.pathname);
    if (!/^(?:[A-Za-z0-9_-]{43}|p[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22})$/.test(token)) {
      setError("Convite inválido ou expirado.");
      return;
    }
    void fetch(trixusApiBaseUrl() + "/public/calls/resolve", {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        if (!response.ok) throw Error("Convite inválido ou expirado.");
        const room = (await response.json()) as { id: string };
        if (!/^[a-f0-9-]{36}$/i.test(room.id)) throw Error("Convite inválido.");
        if (active) {
          try {
            sessionStorage.removeItem("trixus-call-short-pending");
          } catch {
            /* Optional storage. */
          }
          window.location.replace("/chamada/" + room.id + "#convite=" + token);
        }
      })
      .catch(() => {
        if (active)
          setError("Não foi possível abrir o convite. Verifique se ele ainda está válido.");
      });
    return () => {
      active = false;
    };
  }, [initialToken]);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <p role={error ? "alert" : "status"}>{error || "Abrindo chamada TRIXUS…"}</p>
    </main>
  );
}
