import { useEffect, useState } from "react";
/** A participant's missing photo must never fall back to another participant's branding. */
export function CallParticipantAvatar({ name, src }: { name: string; src?: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? (
    <img
      src={src}
      referrerPolicy="no-referrer"
      alt={`Foto de ${name}`}
      className="call-participant-avatar rounded-full object-cover"
      onError={() => setFailed(true)}
    />
  ) : (
    <span
      aria-label={`Sem foto de ${name}`}
      className="call-participant-avatar flex items-center justify-center rounded-full bg-gradient-brand text-white font-semibold"
    >
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join("")
        .toUpperCase() || "?"}
    </span>
  );
}
