import { useState } from "react";
import { Copy, Share2, Video, Send, Info, CheckCheck } from "lucide-react";
import { Button } from "@/components/trixus-library";
/** The server-generated invitation is reused; no new room or message is sent here. */
export function CallInviteActions({
  url,
  onInvite,
  invited = false,
  busy = false,
  canInvite = true,
  error,
}: {
  url: string;
  onInvite?: () => void;
  invited?: boolean;
  busy?: boolean;
  canInvite?: boolean;
  error?: string;
}) {
  const [status, setStatus] = useState("");
  return (
    <section className="call-waiting call-invitation" aria-label="Convite da chamada">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Video size={18} />
        Convite da chamada
      </h3>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="my-2 block truncate text-xs text-blue-300 underline"
        title={url}
      >
        {url}
      </a>
      <div className="flex flex-wrap gap-2">
        {onInvite && (
          <Button
            size="sm"
            title={invited ? "Enviar convite novamente" : "Enviar convite"}
            className={invited ? "call-invite-confirmed" : undefined}
            disabled={busy || !canInvite}
            onClick={onInvite}
          >
            {invited ? <CheckCheck size={16} /> : <Send size={16} />}
            {busy ? "Enviando convite…" : invited ? "Convite enviado" : "Enviar convite"}
          </Button>
        )}
        <Button
          size="sm"
          title={status === "Link copiado." ? "Copiar link novamente" : "Copiar link"}
          className={status === "Link copiado." ? "call-invite-confirmed" : undefined}
          disabled={!url}
          onClick={() =>
            void navigator.clipboard
              .writeText(url)
              .then(() => setStatus("Link copiado."))
              .catch(() => setStatus("Não foi possível copiar o link."))
          }
        >
          {status === "Link copiado." ? <CheckCheck size={16} /> : <Copy size={16} />}
          {status === "Link copiado."
            ? "Link copiado"
            : status === "Não foi possível copiar o link."
              ? "Tentar copiar novamente"
              : "Copiar link"}
        </Button>
        {typeof navigator !== "undefined" && !!navigator.share && (
          <Button
            size="sm"
            title="Compartilhar convite"
            onClick={() => void navigator.share({ title: "Chamada TRIXUS", url }).catch(() => {})}
          >
            <Share2 size={16} />
            Compartilhar convite
          </Button>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-left text-xs !text-amber-200"
        >
          <Info size={16} className="shrink-0" />
          <span>
            {error ===
            "Convite ainda não confirmado. Retome o envio preparado ou encerre esta chamada."
              ? "O envio do convite ainda não foi confirmado. Tente enviá-lo novamente ou encerre a chamada."
              : error}
          </span>
        </p>
      )}
    </section>
  );
}
