import { useState } from "react";
import { Copy, Share2, Video, Send, Info } from "lucide-react";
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
    <section className="call-waiting text-left" aria-label="Convite da chamada">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Video size={18} />
        Convite da chamada
      </h3>
      <p className="mt-1">Compartilhe somente com as pessoas que deseja convidar.</p>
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
        {onInvite && !invited && (
          <Button size="sm" disabled={busy || !canInvite} onClick={onInvite}>
            <Send size={16} />
            {busy ? "Enviando convite…" : "Enviar convite"}
          </Button>
        )}
        {onInvite && invited && (
          <p role="status" className="self-center">
            Convite enviado.
          </p>
        )}
        <Button
          size="sm"
          disabled={!url}
          onClick={() =>
            void navigator.clipboard
              .writeText(url)
              .then(() => setStatus("Link copiado."))
              .catch(() => setStatus("Não foi possível copiar o link."))
          }
        >
          <Copy size={16} />
          Copiar link
        </Button>
        {typeof navigator !== "undefined" && !!navigator.share && (
          <Button
            size="sm"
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
      {status && (
        <p role="status" className="mt-2">
          {status}
        </p>
      )}
    </section>
  );
}
