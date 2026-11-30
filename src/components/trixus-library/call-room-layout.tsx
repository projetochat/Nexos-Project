import { useRef, useState, type ReactNode } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { Button, LogoMark } from "../ui-kit";
/** Call-only dark surface. Media and admission are owned by the existing room controllers. */
export function CallRoomLayout({
  title,
  subtitle,
  stage,
  children,
  controls,
  ended = false,
  logoUrl,
}: {
  title: string;
  subtitle?: ReactNode;
  stage: ReactNode;
  children?: ReactNode;
  controls?: ReactNode;
  ended?: boolean;
  logoUrl?: string | null;
}) {
  const root = useRef<HTMLElement>(null);
  return (
    <section
      ref={root}
      className="trixus-call-surface call-room"
      aria-label="Sala de chamada TRIXUS"
    >
      <header className="call-room-heading">
        {logoUrl ? (
          <img
            className="size-8 shrink-0 rounded-lg object-contain"
            src={logoUrl}
            referrerPolicy="no-referrer"
            alt="Logo da instância"
          />
        ) : (
          <LogoMark size={28} />
        )}
        <div className="min-w-0">
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Tela cheia"
          title="Tela cheia"
          disabled={typeof document === "undefined" || !document.fullscreenEnabled}
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen?.();
            else void root.current?.requestFullscreen?.().catch(() => {});
          }}
        >
          <Maximize2 size={18} />
        </Button>
      </header>
      <div className="call-room-body">
        <div className="call-room-stage" data-ended={ended}>
          {stage}
        </div>
        <div className="call-room-panels">{children}</div>
      </div>
      {controls && (
        <footer className="call-room-controls" aria-label="Controles da chamada">
          {controls}
        </footer>
      )}
    </section>
  );
}
export function CallRoomPanel({
  title,
  children,
  open = false,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="call-room-panel" open={open || undefined}>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

/** Enlarges the existing tile without recreating its media or leaving the conversation. */
export function CallVideoTile({
  children,
  local = false,
  className = "",
}: {
  children: ReactNode;
  local?: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className={`call-video-tile ${className}`} data-local={local} data-expanded={expanded}>
      {children}
      <Button
        variant="secondary"
        size="icon"
        className="call-tile-expand"
        aria-label={expanded ? "Restaurar grade de vídeos" : "Expandir vídeo ou tela compartilhada"}
        title={expanded ? "Restaurar grade" : "Expandir"}
        aria-pressed={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </Button>
    </div>
  );
}
