import { useState } from "react";
import { Copy, Share2, Video } from "lucide-react";
import { Button } from "@/components/trixus-library";
/** The server-generated invitation is reused; no new room or message is sent here. */
export function CallInviteActions({ url }: { url: string }) {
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
        <Button
          size="sm"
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
      {status && (
        <p role="status" className="mt-2">
          {status}
        </p>
      )}
    </section>
  );
}
