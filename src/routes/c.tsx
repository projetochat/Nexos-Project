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
function ShortCallInvitation() {
  const [error, setError] = useState("");
  const invitation = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    const token = invitation.current ?? window.location.hash.slice(1);
    invitation.current = token;
    window.history.replaceState(null, "", window.location.pathname);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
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
        if (active) window.location.replace("/chamada/" + room.id + "#convite=" + token);
      })
      .catch(() => {
        if (active)
          setError("Não foi possível abrir o convite. Verifique se ele ainda está válido.");
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <p role={error ? "alert" : "status"}>{error || "Abrindo chamada TRIXUS…"}</p>
    </main>
  );
}
