import { MicOff } from "lucide-react";
export function CallMutedIndicator({ muted }: { muted: boolean }) {
  return muted ? (
    <span
      className="call-muted-indicator"
      role="img"
      aria-label="Microfone silenciado"
      title="Microfone silenciado"
    >
      <MicOff size={16} aria-hidden="true" />
    </span>
  ) : null;
}
