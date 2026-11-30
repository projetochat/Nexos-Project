import { formatCallElapsed } from "@/lib/call-clock";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Maximize2, Minimize2, Fullscreen, Timer } from "lucide-react";
import { Button, LogoMark } from "../ui-kit";
import { CallWindowMaximizeContext } from "./call-window-context";
/** Call-only dark surface. Media and admission are owned by the existing room controllers. */
export function CallRoomLayout({
  title,
  subtitle,
  stage,
  children,
  controls,
  ended = false,
  elapsedSeconds,
  logoUrl,
}: {
  title: string;
  subtitle?: ReactNode;
  stage: ReactNode;
  children?: ReactNode;
  controls?: ReactNode;
  ended?: boolean;
  elapsedSeconds?: number;
  logoUrl?: string | null;
}) {
  const root = useRef<HTMLElement>(null);
  const maximizeInConversation = useContext(CallWindowMaximizeContext);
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
        {elapsedSeconds !== undefined && (
          <span
            className="call-elapsed-clock"
            role="timer"
            aria-label="Tempo de reunião"
            title="Tempo desde a entrada do atendente"
          >
            <span
              className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-blue-500/25"
              aria-hidden="true"
            >
              <Timer size={16} />
            </span>
            <span>{formatCallElapsed(elapsedSeconds)}</span>
          </span>
        )}
        <Button
          variant="ghost"
          size="sm"
          aria-label={maximizeInConversation ? "Maximizar chamada na conversa" : "Tela cheia"}
          title={maximizeInConversation ? "Maximizar na conversa" : "Tela cheia"}
          disabled={
            !maximizeInConversation &&
            (typeof document === "undefined" || !document.fullscreenEnabled)
          }
          onClick={() => {
            if (maximizeInConversation) {
              maximizeInConversation();
              return;
            }
            if (document.fullscreenElement) void document.exitFullscreen?.();
            else void root.current?.requestFullscreen?.().catch(() => {});
          }}
        >
          {maximizeInConversation ? <Maximize2 size={18} /> : <Fullscreen size={18} />}
          <span className="text-xs">{maximizeInConversation ? "Maximizar" : "Tela cheia"}</span>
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

type VideoGridState = {
  focused: string | null;
  focus: (id: string | null) => void;
  register: (id: string) => () => void;
};
const VideoGridContext = createContext<VideoGridState | null>(null);
/** Focus changes only layout: every participant and media element remains mounted. */
export function CallVideoGrid({
  children,
  live = false,
  count = 0,
}: {
  children: ReactNode;
  live?: boolean;
  count?: number;
}) {
  const [focused, focus] = useState<string | null>(null);
  const [tiles, setTiles] = useState<string[]>([]);
  const register = useCallback((id: string) => {
    setTiles((current) => (current.includes(id) ? current : [...current, id]));
    return () => {
      setTiles((current) => current.filter((item) => item !== id));
      focus((current) => (current === id ? null : current));
    };
  }, []);
  const size = tiles.length || count;
  return (
    <VideoGridContext.Provider value={{ focused, focus, register }}>
      <div
        className="call-video-grid"
        data-live={live}
        data-count={size}
        data-focused={Boolean(focused)}
        style={
          {
            "--call-thumbnail-rows": Math.max(1, size - 1),
            "--call-grid-rows": Math.max(1, Math.ceil(size / 2)),
          } as CSSProperties
        }
      >
        {children}
      </div>
    </VideoGridContext.Provider>
  );
}
/** Highlights one existing tile; the remaining videos become a participant strip. */
export function CallVideoTile({
  children,
  local = false,
  className = "",
}: {
  children: ReactNode;
  local?: boolean;
  className?: string;
}) {
  const grid = useContext(VideoGridContext);
  const id = useId();
  const register = grid?.register;
  useEffect(() => register?.(id), [register, id]);
  const [standaloneExpanded, setStandaloneExpanded] = useState(false);
  const expanded = grid ? grid.focused === id : standaloneExpanded;
  return (
    <div className={`call-video-tile ${className}`} data-local={local} data-expanded={expanded}>
      {children}
      <Button
        variant="secondary"
        size="icon"
        className="call-tile-expand"
        aria-label={expanded ? "Restaurar grade de vídeos" : "Expandir vídeo ou tela compartilhada"}
        title={expanded ? "Restaurar grade" : "Destacar"}
        aria-pressed={expanded}
        onClick={() => (grid ? grid.focus(expanded ? null : id) : setStandaloneExpanded(!expanded))}
      >
        {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </Button>
    </div>
  );
}
